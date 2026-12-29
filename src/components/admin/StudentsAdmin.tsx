"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RefreshCw, Search } from "lucide-react";
import {
  archiveStudent,
  createStudent,
  restoreStudent,
  updateStudent,
} from "@/actions/student-actions";
import { generateStudentId, type StudentEditEntry } from "@/lib/student-admin";
import { toAdminCredentialFileUrl } from "@/lib/credential-file-url";
import Badge from "./ui/Badge";
import Button, { getButtonClasses } from "./ui/Button";
import Card from "./ui/Card";
import ConfirmDialog from "./ui/ConfirmDialog";
import FileDrop from "./ui/FileDrop";
import FormField from "./ui/FormField";
import Input from "./ui/Input";
import PageHeader from "./ui/PageHeader";

export interface AdminStudentRow {
  id: string;
  student_id: string;
  name: string;
  email: string;
  institution: string | null;
  photo_url: string | null;
  archived_at: string | null;
  edit_history: StudentEditEntry[] | null;
  certificate_count: number;
  card_count: number;
}

const STUDENT_FIELD_LABELS: Record<string, string> = {
  name: "Name",
  studentId: "Student ID",
  email: "Email",
  institution: "Institution",
  photoUrl: "Photo",
};

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function formatTimestampUtc(value: string | null | undefined): string {
  if (!value) return "Date not recorded";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "Date not recorded";
  const day = String(d.getUTCDate()).padStart(2, "0");
  const month = MONTH_SHORT[d.getUTCMonth()];
  const year = d.getUTCFullYear();
  const hours = String(d.getUTCHours()).padStart(2, "0");
  const mins = String(d.getUTCMinutes()).padStart(2, "0");
  return `${day} ${month} ${year}, ${hours}:${mins} UTC`;
}

function mapStudentError(error: string | undefined, fieldMessage?: string): string {
  switch (error) {
    case "UNAUTHORIZED":
      return "Your session has expired. Please sign in again.";
    case "INVALID_INPUT":
      return fieldMessage || "Check the required fields and try again.";
    case "STUDENT_ID_IN_USE":
      return "That student ID is already in use.";
    case "EMAIL_IN_USE":
      return "That email address is already registered to another student.";
    case "DUPLICATE_STUDENT":
      return "A student with that ID or email already exists.";
    case "PRIVATE_BLOB_NOT_CONFIGURED":
      return "private blob store not configured";
    case "PUBLIC_BLOB_NOT_CONFIGURED":
      return "public blob store not configured";
    case "STUDENT_PHOTO_UPLOAD_FAILED":
      return "The photo could not be uploaded. Please try again.";
    case "DATABASE_MIGRATION_MISSING":
      return "The database is missing required student migrations. Run npm run db:migrate and try again.";
    case "NOT_FOUND":
      return "The student was not found. Refresh the page and try again.";
    default:
      return "The student could not be saved. Please try again.";
  }
}

function StudentEditHistory({ entries }: { entries: StudentEditEntry[] | null }) {
  if (!entries || entries.length === 0) return null;
  return (
    <div className="grid gap-1 rounded-ba-sm border border-ba-border bg-ba-surface-2 p-2">
      <p className="ba-label text-ba-text-muted">Edit history</p>
      {entries.map((entry, idx) => (
        <p key={`${entry.changedAt}-${idx}`} className="text-xs text-ba-text-muted">
          Edited by {entry.changedByRole === "admin" ? "Administrator" : entry.changedByRole} ·{" "}
          {formatTimestampUtc(entry.changedAt)} ·{" "}
          {Object.keys(entry.changes)
            .map((key) => STUDENT_FIELD_LABELS[key] ?? key)
            .join(", ")}
        </p>
      ))}
    </div>
  );
}

function StudentCard({
  student,
  onUpdate,
}: {
  student: AdminStudentRow;
  onUpdate: (id: string, patch: Partial<AdminStudentRow>) => void;
}) {
  const router = useRouter();
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isArchiving, setIsArchiving] = useState(false);
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false);
  const [editError, setEditError] = useState("");
  const [rowStatus, setRowStatus] = useState<{ kind: "pending" | "success" | "error"; message: string } | null>(null);

  const [name, setName] = useState(student.name);
  const [studentId, setStudentId] = useState(student.student_id);
  const [email, setEmail] = useState(student.email);
  const [institution, setInstitution] = useState(student.institution ?? "");
  const [photoFile, setPhotoFile] = useState<File | null>(null);

  const saveEdit = async () => {
    setIsSaving(true);
    setEditError("");
    setRowStatus({ kind: "pending", message: "Saving changes — please wait…" });
    try {
      const result = await updateStudent({
        id: student.id,
        name,
        studentId,
        email,
        institution: institution || null,
        photoFile,
      });
      if (result.success) {
        setPhotoFile(null);
        setIsEditing(false);
        onUpdate(student.id, {
          name: result.updated.name,
          student_id: result.updated.student_id,
          email: result.updated.email,
          institution: result.updated.institution,
          photo_url: result.updated.photo_url,
          edit_history: result.updated.edit_history,
        });
        setRowStatus({ kind: "success", message: "Student changes saved." });
        router.refresh();
      } else {
        const msg = mapStudentError(result.error, "fieldMessage" in result ? result.fieldMessage : undefined);
        setEditError(msg);
        setRowStatus({ kind: "error", message: msg });
      }
    } catch {
      const msg = "The student could not be updated. Please try again.";
      setEditError(msg);
      setRowStatus({ kind: "error", message: msg });
    } finally {
      setIsSaving(false);
    }
  };

  const toggleArchive = async () => {
    setIsArchiving(true);
    setRowStatus({
      kind: "pending",
      message: student.archived_at
        ? "Restoring student — please wait…"
        : "Archiving student — updating record, please wait…",
    });
    try {
      const result = student.archived_at
        ? await restoreStudent({ id: student.id })
        : await archiveStudent({ id: student.id });
      if (result.success) {
        setArchiveConfirmOpen(false);
        onUpdate(student.id, { archived_at: result.archivedAt ?? null });
        setRowStatus({
          kind: "success",
          message: student.archived_at ? "Student restored." : "Student archived.",
        });
        router.refresh();
      } else {
        setRowStatus({
          kind: "error",
          message: mapStudentError(result.error),
        });
      }
    } catch {
      setRowStatus({
        kind: "error",
        message: "The student archive state could not be updated. Please try again.",
      });
    } finally {
      setIsArchiving(false);
    }
  };

  return (
    <Card
      title={student.name}
      description={`${student.student_id} — ${student.email}`}
      action={student.archived_at ? <Badge variant="warning">Archived</Badge> : undefined}
    >
      <div className="grid gap-3">
        <div className="flex flex-wrap items-center gap-3 text-sm text-ba-text-muted">
          {student.institution ? <span>{student.institution}</span> : <span>No institution recorded</span>}
          <span>·</span>
          <span className="ba-tabular">{student.certificate_count} certificates</span>
          <span>·</span>
          <span className="ba-tabular">{student.card_count} membership cards</span>
        </div>

        <StudentEditHistory entries={student.edit_history} />

        {isEditing ? (
          <div className="grid grid-cols-1 gap-3 rounded-ba-sm border border-ba-border bg-ba-surface-2 p-3 md:grid-cols-2">
            <FormField id={`edit-stu-name-${student.id}`} label="Full name">
              <Input id={`edit-stu-name-${student.id}`} value={name} maxLength={200} onChange={(e) => setName(e.target.value)} />
            </FormField>
            <FormField id={`edit-stu-id-${student.id}`} label="Student ID">
              <Input id={`edit-stu-id-${student.id}`} value={studentId} maxLength={64} onChange={(e) => setStudentId(e.target.value.toUpperCase())} />
            </FormField>
            <FormField id={`edit-stu-email-${student.id}`} label="Email">
              <Input id={`edit-stu-email-${student.id}`} type="email" value={email} maxLength={200} onChange={(e) => setEmail(e.target.value)} />
            </FormField>
            <FormField id={`edit-stu-inst-${student.id}`} label="Institution">
              <Input id={`edit-stu-inst-${student.id}`} value={institution} maxLength={200} onChange={(e) => setInstitution(e.target.value)} />
            </FormField>
            <div className="md:col-span-2">
              <FormField id={`edit-stu-photo-${student.id}-file`} label="Replace photo" hint="Optional. JPG, PNG or WebP, up to 4 MB.">
                <FileDrop
                  id={`edit-stu-photo-${student.id}`}
                  label="Replace photo"
                  urlValue=""
                  previewSrc={toAdminCredentialFileUrl(student.photo_url) || "/logo.webp"}
                  selectedFileName={photoFile?.name ?? null}
                  accept="image/jpeg,image/png,image/webp"
                  showPreview={Boolean(photoFile || student.photo_url)}
                  showUrlInput={false}
                  showLabel={false}
                  chooseLabel="Choose file"
                  disabled={isSaving}
                  onUrlChange={() => {}}
                  onFileSelect={setPhotoFile}
                  onRemove={() => setPhotoFile(null)}
                />
              </FormField>
            </div>
            {editError && <p role="alert" className="md:col-span-2 ba-body text-ba-danger">{editError}</p>}
            <div className="md:col-span-2 flex flex-wrap gap-2">
              <Button variant="primary" size="sm" loading={isSaving} onClick={() => { void saveEdit(); }}>
                {isSaving ? "Saving…" : "Save changes"}
              </Button>
              <Button variant="ghost" size="sm" disabled={isSaving} onClick={() => { setIsEditing(false); setEditError(""); setPhotoFile(null); }}>
                Cancel
              </Button>
            </div>
          </div>
        ) : null}

        {rowStatus && (
          <p
            role={rowStatus.kind === "error" ? "alert" : "status"}
            aria-live={rowStatus.kind === "error" ? "assertive" : "polite"}
            className={
              rowStatus.kind === "error"
                ? "ba-body text-ba-danger"
                : rowStatus.kind === "success"
                  ? "ba-body text-ba-success"
                  : "ba-body text-ba-text-muted"
            }
          >
            {rowStatus.message}
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          <Link
            href={`/admin/students/${student.id}`}
            className={getButtonClasses({ variant: "secondary", size: "md" })}
          >
            View details
          </Link>
          <Button variant="secondary" disabled={isArchiving} onClick={() => { setIsEditing((prev) => !prev); setEditError(""); }}>
            {isEditing ? "Close editor" : "Edit"}
          </Button>
          {student.archived_at ? (
            <Button variant="secondary" loading={isArchiving} onClick={() => { void toggleArchive(); }}>
              Restore
            </Button>
          ) : (
            <Button variant="ghost" disabled={isArchiving} onClick={() => setArchiveConfirmOpen(true)}>
              Archive
            </Button>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={archiveConfirmOpen}
        title={`Archive ${student.name}?`}
        body="This hides the student from the credential picker. Their existing certificates and membership cards keep verifying as valid, and you can restore the student at any time."
        confirmLabel="Archive student"
        loading={isArchiving}
        onCancel={() => { if (!isArchiving) setArchiveConfirmOpen(false); }}
        onConfirm={() => { void toggleArchive(); }}
      />
    </Card>
  );
}

export default function StudentsAdmin({
  initialStudents,
  initialGeneratedId,
}: {
  initialStudents: AdminStudentRow[];
  initialGeneratedId: string;
}) {
  const router = useRouter();
  const [studentPatches, setStudentPatches] = useState<Record<string, Partial<AdminStudentRow>>>({});
  const [createdStudents, setCreatedStudents] = useState<AdminStudentRow[]>([]);
  const [showArchived, setShowArchived] = useState(false);

  const [query, setQuery] = useState("");
  const [searchIds, setSearchIds] = useState<string[] | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const abortRef = useRef<AbortController | null>(null);

  const [name, setName] = useState("");
  const [studentId, setStudentId] = useState(initialGeneratedId);
  const [email, setEmail] = useState("");
  const [institution, setInstitution] = useState("");
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [createErrors, setCreateErrors] = useState<Record<string, string>>({});
  const [createFeedback, setCreateFeedback] = useState<{ kind: "error" | "success"; message: string } | null>(null);

  const validateCreateFields = () => {
    const errors: Record<string, string> = {};
    if (!name.trim()) errors.name = "Enter the student's name.";
    else if (name.trim().length > 200) errors.name = "Name cannot exceed 200 characters.";
    if (!studentId.trim()) errors.studentId = "Enter a student ID.";
    else if (studentId.trim().length < 3 || studentId.trim().length > 64) errors.studentId = "Student ID must be between 3 and 64 characters.";
    if (!email.trim()) errors.email = "Enter an email address.";
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) errors.email = "Enter a valid email address.";
    else if (email.trim().length > 200) errors.email = "Email cannot exceed 200 characters.";
    if (institution.trim().length > 200) errors.institution = "Institution cannot exceed 200 characters.";
    return errors;
  };

  useEffect(() => {
    const trimmed = query.trim();
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    if (trimmed.length < 2) {
      return;
    }

    const timer = window.setTimeout(async () => {
      const controller = new AbortController();
      abortRef.current = controller;
      setIsSearching(true);
      setSearchError("");
      try {
        const res = await fetch(
          `/api/admin/students?q=${encodeURIComponent(trimmed)}&includeArchived=1`,
          { signal: controller.signal, cache: "no-store" }
        );
        if (controller.signal.aborted) return;
        if (!res.ok) throw new Error("Search failed");
        const payload = (await res.json()) as { success?: boolean; data?: { id: string }[] };
        if (!payload.success || !Array.isArray(payload.data)) throw new Error("Search failed");
        setSearchIds(payload.data.map((row) => row.id));
      } catch {
        if (!controller.signal.aborted) {
          setSearchError("Students could not be searched. Please try again.");
        }
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          setIsSearching(false);
        }
      }
    }, 250);

    return () => {
      window.clearTimeout(timer);
      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
      }
    };
  }, [query]);

  const seen = new Set<string>();
  const combinedStudents = [...createdStudents, ...initialStudents]
    .filter((item) => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    })
    .map((item) => (studentPatches[item.id] ? { ...item, ...studentPatches[item.id] } : item));

  const updateStudentItem = (id: string, patch: Partial<AdminStudentRow>) => {
    setStudentPatches((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }));
  };

  const filteredBySearch = searchIds === null
    ? combinedStudents
    : combinedStudents.filter((s) => searchIds.includes(s.id));

  const activeStudents = filteredBySearch.filter((s) => !s.archived_at);
  const archivedStudents = filteredBySearch.filter((s) => Boolean(s.archived_at));

  const handleCreate = async () => {
    const errors = validateCreateFields();
    setCreateErrors(errors);
    if (Object.keys(errors).length > 0) {
      setCreateFeedback(null);
      return;
    }
    setIsCreating(true);
    setCreateFeedback(null);
    try {
      const result = await createStudent({
        name,
        studentId,
        email,
        institution: institution || null,
        photoFile,
      });
      if (result.success) {
        setCreatedStudents((prev) => [result.student, ...prev]);
        setName("");
        setEmail("");
        setInstitution("");
        setPhotoFile(null);
        setStudentId(generateStudentId());
        setCreateFeedback({ kind: "success", message: `Created ${result.student.name} (${result.student.student_id}).` });
        router.refresh();
      } else {
        setCreateFeedback({
          kind: "error",
          message: mapStudentError(result.error, "fieldMessage" in result ? result.fieldMessage : undefined),
        });
      }
    } catch {
      setCreateFeedback({ kind: "error", message: "The student could not be created. Please try again." });
    } finally {
      setIsCreating(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Students"
        description="Create, edit, archive and view student records and credentials."
      />

      <Card title="Create student">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <FormField id="create-student-name" label="Full name" error={createErrors.name}>
            <Input
              id="create-student-name"
              value={name}
              maxLength={200}
              hasError={Boolean(createErrors.name)}
              onChange={(e) => {
                setName(e.target.value);
                if (createErrors.name) setCreateErrors((prev) => ({ ...prev, name: "" }));
              }}
            />
          </FormField>
          <FormField id="create-student-id" label="Student ID" hint="Format: BA-YYYY-XXXX. Editable before saving." error={createErrors.studentId}>
            <div className="flex gap-2">
              <Input
                id="create-student-id"
                value={studentId}
                maxLength={64}
                hasError={Boolean(createErrors.studentId)}
                onChange={(e) => {
                  setStudentId(e.target.value.toUpperCase());
                  if (createErrors.studentId) setCreateErrors((prev) => ({ ...prev, studentId: "" }));
                }}
              />
              <Button variant="secondary" size="md" aria-label="Generate new student ID" onClick={() => setStudentId(generateStudentId())}>
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </FormField>
          <FormField id="create-student-email" label="Email" error={createErrors.email}>
            <Input
              id="create-student-email"
              type="email"
              value={email}
              maxLength={200}
              hasError={Boolean(createErrors.email)}
              onChange={(e) => {
                setEmail(e.target.value);
                if (createErrors.email) setCreateErrors((prev) => ({ ...prev, email: "" }));
              }}
            />
          </FormField>
          <FormField id="create-student-institution" label="Institution" error={createErrors.institution}>
            <Input
              id="create-student-institution"
              value={institution}
              maxLength={200}
              hasError={Boolean(createErrors.institution)}
              onChange={(e) => {
                setInstitution(e.target.value);
                if (createErrors.institution) setCreateErrors((prev) => ({ ...prev, institution: "" }));
              }}
            />
          </FormField>
          <div className="md:col-span-2">
            <FormField id="create-student-photo-file" label="Photo" hint="Optional. JPG, PNG or WebP, up to 4 MB.">
              <FileDrop
                id="create-student-photo"
                label="Photo"
                urlValue=""
                previewSrc="/logo.webp"
                selectedFileName={photoFile?.name ?? null}
                accept="image/jpeg,image/png,image/webp"
                showPreview={false}
                showUrlInput={false}
                showLabel={false}
                chooseLabel="Choose file"
                disabled={isCreating}
                onUrlChange={() => {}}
                onFileSelect={setPhotoFile}
                onRemove={() => setPhotoFile(null)}
              />
            </FormField>
          </div>
          {createFeedback && (
            <p
              role={createFeedback.kind === "error" ? "alert" : "status"}
              className={
                createFeedback.kind === "error"
                  ? "md:col-span-2 rounded-ba-sm border border-ba-danger/40 bg-ba-danger/10 px-3 py-2 ba-body text-ba-danger"
                  : "md:col-span-2 rounded-ba-sm border border-ba-success/40 bg-ba-success/10 px-3 py-2 ba-body text-ba-success"
              }
            >
              {createFeedback.message}
            </p>
          )}
          <div className="md:col-span-2">
            <Button
              variant="primary"
              loading={isCreating}
              disabled={isCreating}
              onClick={() => { void handleCreate(); }}
            >
              {isCreating ? "Creating student…" : "Create student"}
            </Button>
          </div>
        </div>
      </Card>

      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ba-text-muted" aria-hidden="true" />
        <Input
          type="search"
          value={query}
          onChange={(e) => {
            const next = e.target.value;
            setQuery(next);
            if (next.trim().length < 2) {
              setSearchIds(null);
              setIsSearching(false);
              setSearchError("");
            }
          }}
          placeholder="Search students by name, ID or email"
          aria-label="Search students by name, ID or email"
          className="pl-10"
        />
        {isSearching && <p role="status" className="mt-1 text-xs text-ba-text-muted">Searching…</p>}
        {searchError && <p role="alert" className="mt-1 text-xs text-ba-danger">{searchError}</p>}
      </div>

      <section className="flex flex-col gap-3" aria-labelledby="students-list-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="students-list-heading" className="ba-title text-ba-text">
            Students ({activeStudents.length})
          </h2>
          {archivedStudents.length > 0 && (
            <Button variant="ghost" size="sm" onClick={() => setShowArchived((prev) => !prev)}>
              {showArchived ? "Hide archived" : `Show archived (${archivedStudents.length})`}
            </Button>
          )}
        </div>

        {activeStudents.length === 0 ? (
          <Card
            title={query.trim().length >= 2 ? "No matching students" : "No students yet"}
            description={query.trim().length >= 2 ? "Try a different name, student ID or email." : "Create your first student using the form above."}
          />
        ) : (
          <div className="flex flex-col gap-3">
            {activeStudents.map((student) => (
              <StudentCard key={student.id} student={student} onUpdate={updateStudentItem} />
            ))}
          </div>
        )}

        {showArchived && archivedStudents.length > 0 && (
          <div className="mt-4 flex flex-col gap-3">
            <h3 className="ba-label text-ba-text-muted">Archived students</h3>
            {archivedStudents.map((student) => (
              <StudentCard key={student.id} student={student} onUpdate={updateStudentItem} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
