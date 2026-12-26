"use client";

import { useEffect, useRef, useState, useTransition, type RefObject } from "react";
import { useRouter } from "next/navigation";
import { createStudent } from "@/actions/student-actions";
import { generateStudentId } from "@/lib/student-admin";
import {
  archiveCertificate,
  archiveMembershipCard,
  changeCredentialCode,
  issueCertificate,
  issueMembershipCard,
  removeMembershipCardPhoto,
  replaceMembershipCardPhoto,
  restoreCertificate,
  restoreMembershipCard,
  revokeCertificate,
  revokeMembershipCard,
  updateCertificate,
  updateMembershipCard,
} from "@/actions/credential-actions";
import PageHeader from "./ui/PageHeader";
import Card from "./ui/Card";
import Button from "./ui/Button";
import Input from "./ui/Input";
import Select from "./ui/Select";
import FormField from "./ui/FormField";
import FileDrop from "./ui/FileDrop";
import Badge from "./ui/Badge";
import ConfirmDialog from "./ui/ConfirmDialog";
import StudentSearchResults from "./StudentSearchResults";
import type { StudentSearchActionButtonProps } from "./StudentSearchResults";
import { createCredentialPhotoRemoveHandler } from "@/lib/file-drop-control";
import { toAdminCredentialFileUrl } from "@/lib/credential-file-url";
import {
  CredentialStudentSearchController,
  clearCredentialStudentSearch,
  isCertificateIssueDisabled,
  type CredentialStudentMatch,
} from "@/lib/credential-student-search";

type StudentOption = CredentialStudentMatch;
function StudentSearchButton({ children, ...props }: StudentSearchActionButtonProps) {
  return <Button {...props}>{children ?? ""}</Button>;
}

interface CourseOption { id: string; title: string }
interface CredentialCodeChange {
  previousCode: string;
  newCode: string;
  changedByRole: string;
  changedAt: string | null;
}

interface CredentialEditEntry {
  changedByRole: string;
  changedAt: string;
  changes: Record<string, { from: unknown; to: unknown }>;
}

interface CertificateOption {
  id: string;
  student_id: string | null;
  student_name: string;
  course_name: string;
  certificate_code: string;
  certificate_url: string | null;
  holder_institution: string | null;
  trainer_name: string | null;
  hours: number | string | null;
  result: string | null;
  location: string | null;
  signature_name: string | null;
  previous_code: string | null;
  code_changed_by: string | null;
  code_changed_by_role: string | null;
  code_changed_at: string | null;
  code_change_history: CredentialCodeChange[] | null;
  edit_history: CredentialEditEntry[] | null;
  revoked_at: string | null;
  archived_at: string | null;
}

interface CardOption {
  id: string;
  student_id: string | null;
  student_name: string;
  card_code: string;
  validity_end: string | null;
  member_since: string | null;
  holder_institution: string | null;
  programme: string | null;
  photo_url: string | null;
  previous_code: string | null;
  code_changed_by: string | null;
  code_changed_by_role: string | null;
  code_changed_at: string | null;
  code_change_history: CredentialCodeChange[] | null;
  edit_history: CredentialEditEntry[] | null;
  revoked_at: string | null;
  archived_at: string | null;
}

function revokeErrorMessage(error: string | undefined) {
  switch (error) {
    case "INVALID_INPUT":
      return "The credential ID is invalid. Refresh the page and try again.";
    case "UNAUTHORIZED":
      return "You are not authorised to revoke this credential.";
    case "NOT_FOUND":
      return "The credential was not found. Refresh the page and try again.";
    case "CODE_ALREADY_IN_USE":
      return "That code is already assigned to another credential.";
    case "CERTIFICATE_REVOKE_FAILED":
      return "The certificate could not be revoked. Please try again.";
    case "MEMBERSHIP_CARD_REVOKE_FAILED":
      return "The membership card could not be revoked. Please try again.";
    default:
      return "The credential could not be revoked. Please try again.";
  }
}

function issueErrorMessage(error: string | undefined) {
  switch (error) {
    case "INVALID_INPUT":
      return "Check the required fields and try again.";
    case "CODE_ALREADY_IN_USE":
      return "That code is already assigned to another credential.";
    case "COURSE_NOT_COMPLETED":
      return "The selected student has not completed that course.";
    case "COURSE_NOT_FOUND":
      return "The selected course could not be found.";
    case "PRIVATE_BLOB_NOT_CONFIGURED":
      return "private blob store not configured";
    case "PUBLIC_BLOB_NOT_CONFIGURED":
      return "public blob store not configured";
    case "CERTIFICATE_UPLOAD_FAILED":
      return "The certificate file could not be uploaded to storage. Please try again.";
    case "CARD_PHOTO_UPLOAD_FAILED":
    case "UPLOAD_FAILED":
      return "The file could not be uploaded to storage. Please try again.";
    case "DATABASE_MIGRATION_MISSING":
      return "The database is missing required credential migrations. Run npm run db:migrate and try again.";
    case "CERTIFICATE_CODE_GENERATION_FAILED":
    case "CARD_CODE_GENERATION_FAILED":
      return "A unique code could not be generated. Please try again.";
    default:
      return "The credential could not be issued. Please try again.";
  }
}

function changeCodeErrorMessage(error: string | undefined) {
  switch (error) {
    case "INVALID_INPUT":
      return "Enter a code between 1 and 64 characters.";
    case "UNAUTHORIZED":
      return "You are not authorised to change this code.";
    case "NOT_FOUND":
      return "The credential was not found. Refresh the page and try again.";
    case "CODE_ALREADY_IN_USE":
      return "That code is already assigned to another credential.";
    default:
      return "The credential code could not be changed. Please try again.";
  }
}

const ALLOWED_CERT_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
const ALLOWED_PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_CREDENTIAL_FILE_BYTES = 4 * 1024 * 1024;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function validateHours(value: string): string | null {
  if (!value.trim()) return null;
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return "Enter a number of hours greater than 0.";
  }
  if (numeric > 1000) {
    return "Hours cannot exceed 1,000.";
  }
  return null;
}

function validateCertificateFields(fields: {
  holderType: "existing-student" | "new-person";
  studentId: string;
  holderName: string;
  holderInstitution: string;
  linkType: "course" | "name" | "none";
  courseId: string;
  courseName: string;
  trainerName: string;
  hours: string;
  result: string;
  location: string;
  signatureName: string;
  certificateFile: File | null;
  codeMode: "generate" | "custom";
  customCode: string;
}): Record<string, string> {
  const errors: Record<string, string> = {};
  if (fields.holderType === "existing-student" && !fields.studentId) {
    errors.studentId = "Select a student.";
  }
  if (fields.holderType === "new-person") {
    if (!fields.holderName.trim()) errors.holderName = "Enter the holder's name.";
    else if (fields.holderName.trim().length > 200) errors.holderName = "Holder name cannot exceed 200 characters.";
  }
  if (fields.holderInstitution.length > 200) errors.holderInstitution = "Institution cannot exceed 200 characters.";
  if (fields.linkType === "course" && !fields.courseId) errors.courseId = "Select a course.";
  if (fields.linkType === "name") {
    if (!fields.courseName.trim()) errors.courseName = "Enter a course or qualification name.";
    else if (fields.courseName.trim().length > 200) errors.courseName = "Course name cannot exceed 200 characters.";
  }
  if (fields.trainerName.length > 200) errors.trainerName = "Trainer name cannot exceed 200 characters.";
  const hoursError = validateHours(fields.hours);
  if (hoursError) errors.hours = hoursError;
  if (fields.result.length > 200) errors.result = "Result cannot exceed 200 characters.";
  if (fields.location.length > 200) errors.location = "Location cannot exceed 200 characters.";
  if (fields.signatureName.length > 200) errors.signatureName = "Signature name cannot exceed 200 characters.";
  if (fields.certificateFile) {
    if (fields.certificateFile.size === 0 || fields.certificateFile.size > MAX_CREDENTIAL_FILE_BYTES || !ALLOWED_CERT_TYPES.includes(fields.certificateFile.type)) {
      errors.certificateFile = "Choose a PDF, JPG, PNG or WebP file no larger than 4 MB.";
    }
  }
  if (fields.codeMode === "custom") {
    if (!fields.customCode.trim()) errors.customCode = "Enter a credential code.";
    else if (fields.customCode.trim().length > 64) errors.customCode = "Code cannot exceed 64 characters.";
  }
  return errors;
}

function validateMembershipCardFields(fields: {
  holderType: "existing-student" | "new-person";
  studentId: string;
  holderName: string;
  holderInstitution: string;
  memberSince: string;
  validityEnd: string;
  photoFile: File | null;
  codeMode: "generate" | "custom";
  customCode: string;
}): Record<string, string> {
  const errors: Record<string, string> = {};
  if (fields.holderType === "existing-student" && !fields.studentId) {
    errors.studentId = "Select a student.";
  }
  if (fields.holderType === "new-person") {
    if (!fields.holderName.trim()) errors.holderName = "Enter the holder's name.";
    else if (fields.holderName.trim().length > 200) errors.holderName = "Holder name cannot exceed 200 characters.";
  }
  if (fields.holderInstitution.length > 200) errors.holderInstitution = "Institution cannot exceed 200 characters.";
  if (fields.memberSince && !ISO_DATE_RE.test(fields.memberSince)) errors.memberSince = "Enter a valid date (dd/mm/yyyy).";
  if (fields.validityEnd && !ISO_DATE_RE.test(fields.validityEnd)) errors.validityEnd = "Enter a valid date (dd/mm/yyyy).";
  if (fields.photoFile) {
    if (fields.photoFile.size === 0 || fields.photoFile.size > MAX_CREDENTIAL_FILE_BYTES || !ALLOWED_PHOTO_TYPES.includes(fields.photoFile.type)) {
      errors.photoFile = "Choose a JPG, PNG or WebP photo no larger than 4 MB.";
    }
  }
  if (fields.codeMode === "custom") {
    if (!fields.customCode.trim()) errors.customCode = "Enter a membership number.";
    else if (fields.customCode.trim().length > 64) errors.customCode = "Membership number cannot exceed 64 characters.";
  }
  return errors;
}

function FormFeedback({
  feedback,
  feedbackRef,
}: {
  feedback: { kind: "error" | "success"; message: string } | null;
  feedbackRef: RefObject<HTMLDivElement | null>;
}) {
  if (!feedback) return null;
  const isError = feedback.kind === "error";
  return (
    <div
      ref={feedbackRef}
      role={isError ? "alert" : "status"}
      className={
        isError
          ? "rounded-ba-sm border border-ba-danger/40 bg-ba-danger/10 px-3 py-2 ba-body text-ba-danger"
          : "rounded-ba-sm border border-ba-success/40 bg-ba-success/10 px-3 py-2 ba-body text-ba-success"
      }
    >
      {feedback.message}
    </div>
  );
}

function handleStaleServerAction(
  err: unknown,
  setStatus?: (status: { kind: "pending" | "success" | "error"; message: string }) => void
): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  const isStale =
    msg.includes("An unexpected response was received from the server") ||
    msg.includes("Failed to find Server Action") ||
    msg.includes("was not found on the server");
  if (!isStale) return false;

  if (typeof window !== "undefined") {
    try {
      const key = "ba_stale_action_reload_at";
      const last = Number(window.sessionStorage.getItem(key) ?? "0");
      if (!Number.isFinite(last) || Date.now() - last > 10_000) {
        window.sessionStorage.setItem(key, String(Date.now()));
        setStatus?.({
          kind: "error",
          message: "This page was open across a site update. Reloading to reconnect…",
        });
        window.location.reload();
        return true;
      }
    } catch {
      // sessionStorage may be unavailable; fall through to message
    }
  }
  setStatus?.({
    kind: "error",
    message: "This page is out of date after a site update. Please reload the page and try again.",
  });
  return true;
}

function StudentPicker({
  onSelect,
  inputId,
  disabled = false,
}: {
  onSelect: (studentId: string) => void;
  inputId: string;
  disabled?: boolean;
}) {
  const [searchState, setSearchState] = useState(clearCredentialStudentSearch);
  const inputRef = useRef<HTMLInputElement>(null);
  const [showNewStudent, setShowNewStudent] = useState(false);
  const [newName, setNewName] = useState("");
  const [newStudentId, setNewStudentId] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newInstitution, setNewInstitution] = useState("");
  const [isCreatingStudent, setIsCreatingStudent] = useState(false);
  const [newStudentError, setNewStudentError] = useState("");
  const [controller] = useState(
    () =>
      new CredentialStudentSearchController(
        async (searchQuery, signal) => {
          const response = await fetch(
            `/api/admin/students?q=${encodeURIComponent(searchQuery)}`,
            { signal, cache: "no-store" }
          );
          if (signal.aborted) throw new Error("Student search was aborted");
          if (!response.ok) throw new Error("Student search failed");
          const payload = (await response.json()) as { success?: boolean; data?: StudentOption[] };
          if (!payload.success || !Array.isArray(payload.data)) {
            throw new Error("Student search failed");
          }
          return payload.data;
        },
        setSearchState,
        onSelect
      )
  );

  useEffect(() => () => controller.dispose(), [controller]);

  const handleCreateStudent = async () => {
    setIsCreatingStudent(true);
    setNewStudentError("");
    try {
      const result = await createStudent({
        name: newName,
        studentId: newStudentId,
        email: newEmail,
        institution: newInstitution || null,
      });
      if (result.success) {
        const created: StudentOption = {
          id: result.student.id,
          student_id: result.student.student_id,
          name: result.student.name,
          email: result.student.email,
        };
        setSearchState({
          ...clearCredentialStudentSearch(),
          query: created.student_id,
          students: [created],
          selectedStudentId: created.id,
          selectedStudent: created,
        });
        onSelect(created.id);
        setShowNewStudent(false);
        setNewName("");
        setNewEmail("");
        setNewInstitution("");
      } else {
        setNewStudentError(
          result.error === "STUDENT_ID_IN_USE"
            ? "That student ID is already in use."
            : result.error === "EMAIL_IN_USE"
              ? "That email address is already registered."
              : "fieldMessage" in result && result.fieldMessage
                ? result.fieldMessage
                : "Could not create the student. Please try again."
        );
      }
    } catch {
      setNewStudentError("Could not create the student. Please try again.");
    } finally {
      setIsCreatingStudent(false);
    }
  };

  const listboxId = `${inputId}-listbox`;
  const isExpanded = !searchState.selectedStudent && searchState.students.length > 0;
  const activeOptionId =
    isExpanded && searchState.highlightedIndex >= 0 && searchState.students[searchState.highlightedIndex]
      ? `${listboxId}-option-${searchState.highlightedIndex}`
      : undefined;

  return (
    <div className="grid min-w-0 gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p id={`${inputId}-hint`} className="ba-body text-ba-text-muted">
          Search by name, student ID, or email.
        </p>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={disabled}
          onClick={() => {
            if (!showNewStudent && !newStudentId) setNewStudentId(generateStudentId());
            setShowNewStudent((prev) => !prev);
            setNewStudentError("");
          }}
        >
          {showNewStudent ? "Close new student" : "New student"}
        </Button>
      </div>
      {showNewStudent && (
        <div className="grid grid-cols-1 gap-3 rounded-ba-sm border border-ba-border bg-ba-surface-2 p-3 md:grid-cols-2">
          <FormField id={`${inputId}-new-name`} label="Full name">
            <Input id={`${inputId}-new-name`} value={newName} maxLength={200} onChange={(e) => setNewName(e.target.value)} />
          </FormField>
          <FormField id={`${inputId}-new-id`} label="Student ID">
            <Input id={`${inputId}-new-id`} value={newStudentId} maxLength={64} onChange={(e) => setNewStudentId(e.target.value.toUpperCase())} />
          </FormField>
          <FormField id={`${inputId}-new-email`} label="Email">
            <Input id={`${inputId}-new-email`} type="email" value={newEmail} maxLength={200} onChange={(e) => setNewEmail(e.target.value)} />
          </FormField>
          <FormField id={`${inputId}-new-inst`} label="Institution">
            <Input id={`${inputId}-new-inst`} value={newInstitution} maxLength={200} onChange={(e) => setNewInstitution(e.target.value)} />
          </FormField>
          {newStudentError && <p role="alert" className="md:col-span-2 ba-body text-ba-danger">{newStudentError}</p>}
          <div className="md:col-span-2 flex flex-wrap gap-2">
            <Button
              type="button"
              variant="primary"
              size="sm"
              loading={isCreatingStudent}
              disabled={isCreatingStudent || !newName.trim() || !newStudentId.trim() || !newEmail.trim()}
              onClick={() => { void handleCreateStudent(); }}
            >
              {isCreatingStudent ? "Creating…" : "Create and select"}
            </Button>
          </div>
        </div>
      )}
      <div className="min-w-0">
        <Input
          ref={inputRef}
          id={inputId}
          role="combobox"
          aria-expanded={isExpanded}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-activedescendant={activeOptionId}
          value={searchState.query}
          onChange={(event) => {
            controller.update(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              controller.moveHighlight(event.key === "ArrowDown" ? 1 : -1);
            } else if (event.key === "Enter") {
              event.preventDefault();
              controller.selectHighlighted();
            } else if (event.key === "Escape") {
              event.preventDefault();
              controller.clear();
            }
          }}
          aria-describedby={`${inputId}-hint`}
          placeholder="Search student"
          autoComplete="off"
          disabled={disabled}
        />
      </div>
      <StudentSearchResults
        {...searchState}
        listboxId={listboxId}
        ButtonComponent={StudentSearchButton}
        onSelect={(studentId) => controller.select(studentId)}
        onChangeSelection={() => {
          controller.changeSelection();
          inputRef.current?.focus();
        }}
        onClear={() => controller.clear()}
        onRetry={() => controller.retry()}
      />
    </div>
  );
}

function PhotoUploadControl({
  id,
  file,
  photoUrl,
  onFileChange,
  onRemoveCurrentPhoto,
  disabled = false,
  showControlLabel = true,
}: {
  id: string;
  file: File | null;
  photoUrl: string | null;
  onFileChange: (file: File | null) => void;
  onRemoveCurrentPhoto?: () => void;
  disabled?: boolean;
  showControlLabel?: boolean;
}) {
  const [previewUrl, setPreviewUrl] = useState("");

  useEffect(() => {
    if (!previewUrl) return;
    return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const selectFile = (nextFile: File | null) => {
    setPreviewUrl(nextFile ? URL.createObjectURL(nextFile) : "");
    onFileChange(nextFile);
  };
  const previewSrc = file ? previewUrl : photoUrl || "/logo.webp";

  return (
    <FileDrop
      id={id}
      label="Member photo"
      urlValue=""
      previewSrc={previewSrc}
      selectedFileName={file?.name ?? null}
      accept="image/jpeg,image/png,image/webp"
      aspect="thumbnail"
      showPreview={Boolean(file || photoUrl)}
      showLabel={showControlLabel}
      showUrlInput={false}
      chooseLabel="Choose file"
      disabled={disabled}
      onUrlChange={() => {}}
      onFileSelect={selectFile}
      onRemove={createCredentialPhotoRemoveHandler(
        file,
        () => selectFile(null),
        onRemoveCurrentPhoto
      )}
    />
  );
}

function formatDateOnly(value: string | Date | null | undefined): string {
  if (!value) return "";
  const iso =
    value instanceof Date
      ? Number.isNaN(value.getTime())
        ? ""
        : value.toISOString().slice(0, 10)
      : String(value).slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : iso;
}

function getDisabledIssueReason(errors: Record<string, string>): string | null {
  const keys = Object.keys(errors);
  if (keys.length === 0) return null;
  return errors[keys[0]] ?? null;
}

function formatCredentialActionError(error: string | undefined, fallback: string) {
  if (error === "CREDENTIAL_REVOKED") {
    return "Revoked credentials cannot be edited. Issue a replacement instead.";
  }
  return issueErrorMessage(error) || fallback;
}

const EDIT_FIELD_LABELS: Record<string, string> = {
  holderName: "Holder name",
  courseName: "Course name",
  holderInstitution: "Institution",
  programme: "Programme",
  trainerName: "Trainer name",
  hours: "Hours",
  result: "Result",
  location: "Location",
  signatureName: "Signature name",
  certificateFile: "Certificate file",
  memberSince: "Member since",
  validityEnd: "Expiry date",
  photoFile: "Member photo",
};

function formatEditFieldLabel(key: string): string {
  if (EDIT_FIELD_LABELS[key]) return EDIT_FIELD_LABELS[key];
  const spaced = key.replace(/([A-Z])/g, " $1").trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1).toLowerCase();
}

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

function EditHistoryList({ entries }: { entries: CredentialEditEntry[] | null }) {
  if (!entries || entries.length === 0) return null;
  return (
    <div className="grid gap-1 rounded-ba-sm border border-ba-border bg-ba-surface-2 p-2">
      <p className="ba-label text-ba-text-muted">Edit history</p>
      {entries.map((entry, idx) => (
        <p key={`${entry.changedAt}-${idx}`} className="text-xs text-ba-text-muted">
          Edited by {entry.changedByRole === "admin" ? "Administrator" : entry.changedByRole} ·{" "}
          {formatTimestampUtc(entry.changedAt)} ·{" "}
          {Object.keys(entry.changes).map(formatEditFieldLabel).join(", ")}
        </p>
      ))}
    </div>
  );
}

function CertificateRow({
  certificate,
  onUpdate,
}: {
  certificate: CertificateOption;
  onUpdate?: (id: string, patch: Partial<CertificateOption>) => void;
}) {
  const router = useRouter();
  const [isRevoking, setIsRevoking] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [revokeReason, setRevokeReason] = useState("");
  const [error, setError] = useState("");
  const [code, setCode] = useState(certificate.certificate_code);
  const [codeMessage, setCodeMessage] = useState("");
  const [isSavingCode, setIsSavingCode] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [isArchiving, setIsArchiving] = useState(false);
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false);
  const [editError, setEditError] = useState("");
  const [rowStatus, setRowStatus] = useState<{ kind: "pending" | "success" | "error"; message: string } | null>(null);
  const [editHolderName, setEditHolderName] = useState(certificate.student_name);

  const toggleArchive = async () => {
    setIsArchiving(true);
    setError("");
    setRowStatus({
      kind: "pending",
      message: certificate.archived_at
        ? "Restoring certificate — please wait…"
        : "Archiving certificate — updating record on the server, please wait…",
    });
    try {
      const result = certificate.archived_at
        ? await restoreCertificate({ certificateId: certificate.id })
        : await archiveCertificate({ certificateId: certificate.id });
      if (result.success) {
        setArchiveConfirmOpen(false);
        const nextArchivedAt = certificate.archived_at ? null : (result.archivedAt ?? new Date().toISOString());
        onUpdate?.(certificate.id, { archived_at: nextArchivedAt });
        setRowStatus({
          kind: "success",
          message: certificate.archived_at ? "Certificate restored." : "Certificate archived.",
        });
        router.refresh();
      } else {
        const msg = certificate.archived_at
          ? "The certificate could not be restored. Please try again."
          : "The certificate could not be archived. Please try again.";
        setError(msg);
        setRowStatus({ kind: "error", message: msg });
      }
    } catch {
      const msg = "The certificate archive state could not be updated. Please try again.";
      setError(msg);
      setRowStatus({ kind: "error", message: msg });
    } finally {
      setIsArchiving(false);
    }
  };
  const [editCourseName, setEditCourseName] = useState(certificate.course_name === "Unlinked" ? "" : certificate.course_name);
  const [editInstitution, setEditInstitution] = useState(certificate.holder_institution ?? "");
  const [editTrainer, setEditTrainer] = useState(certificate.trainer_name ?? "");
  const [editHours, setEditHours] = useState(certificate.hours !== null && certificate.hours !== undefined ? String(certificate.hours) : "");
  const [editResult, setEditResult] = useState(certificate.result ?? "");
  const [editLocation, setEditLocation] = useState(certificate.location ?? "");
  const [editSignature, setEditSignature] = useState(certificate.signature_name ?? "");
  const [editFile, setEditFile] = useState<File | null>(null);

  const saveEdit = async () => {
    const hoursErr = validateHours(editHours);
    if (hoursErr) {
      setEditError(hoursErr);
      return;
    }
    setIsSavingEdit(true);
    setEditError("");
    setRowStatus({ kind: "pending", message: "Saving changes — please wait…" });
    try {
      const result = await updateCertificate({
        certificateId: certificate.id,
        holderName: certificate.student_id ? undefined : editHolderName,
        courseName: editCourseName || null,
        holderInstitution: editInstitution || null,
        trainerName: editTrainer || null,
        hours: editHours ? Number(editHours) : null,
        result: editResult || null,
        location: editLocation || null,
        signatureName: editSignature || null,
        certificateFile: editFile,
      });
      if (result.success) {
        setEditFile(null);
        setIsEditing(false);
        if (result.updated) {
          onUpdate?.(certificate.id, {
            ...(result.updated.student_name ? { student_name: result.updated.student_name } : {}),
            course_name: result.updated.course_name,
            holder_institution: result.updated.holder_institution,
            trainer_name: result.updated.trainer_name,
            hours: result.updated.hours,
            result: result.updated.result,
            location: result.updated.location,
            signature_name: result.updated.signature_name,
            certificate_url: result.updated.certificate_url,
            edit_history: result.updated.edit_history as CredentialEditEntry[],
          });
        }
        setRowStatus({ kind: "success", message: "Certificate changes saved." });
        router.refresh();
      } else {
        const msg = formatCredentialActionError(result.error, "The certificate could not be updated. Please try again.");
        setEditError(msg);
        setRowStatus({ kind: "error", message: msg });
      }
    } catch (err) {
      if (handleStaleServerAction(err, setRowStatus)) return;
      console.error("CERTIFICATE_UPDATE_FAILED", err);
      const msg = "The certificate could not be updated. Please try again.";
      setEditError(msg);
      setRowStatus({ kind: "error", message: msg });
    } finally {
      setIsSavingEdit(false);
    }
  };

  const revoke = async () => {
    if (isRevoking || certificate.revoked_at) return;
    setIsRevoking(true);
    setError("");
    setRowStatus({
      kind: "pending",
      message: "Revoking certificate — updating record on the server, please wait…",
    });
    try {
      const result = await revokeCertificate({
        certificateId: certificate.id,
        reason: revokeReason.trim() || undefined,
      });
      if (result.success) {
        setConfirmOpen(false);
        setRevokeReason("");
        onUpdate?.(certificate.id, {
          revoked_at: result.revokedAt ?? new Date().toISOString(),
        });
        setRowStatus({ kind: "success", message: "Certificate revoked." });
        router.refresh();
      } else {
        const msg = revokeErrorMessage(result.error);
        setError(revokeErrorMessage(result.error));
        setRowStatus({ kind: "error", message: msg });
      }
    } catch (err) {
      if (handleStaleServerAction(err, setRowStatus)) return;
      console.error("CERTIFICATE_REVOKE_FAILED", err);
      const msg = "The certificate could not be revoked. Please try again.";
      setError(msg);
      setRowStatus({ kind: "error", message: msg });
    } finally {
      setIsRevoking(false);
    }
  };

  const updateCode = async () => {
    setIsSavingCode(true);
    setCodeMessage("");
    try {
      const result = await changeCredentialCode({
        kind: "certificate",
        credentialId: certificate.id,
        code,
      });
      if (result.success) {
        router.refresh();
      } else {
        setCodeMessage(changeCodeErrorMessage(result.error));
      }
    } catch {
      setCodeMessage("The certificate code could not be changed. Please try again.");
    } finally {
      setIsSavingCode(false);
    }
  };

  return (
    <Card
      title={certificate.student_name}
      description={`${certificate.course_name || "Unlinked"} — ${certificate.certificate_code}`}
      action={
        certificate.archived_at
          ? <Badge variant="warning">Archived</Badge>
          : certificate.revoked_at
            ? <Badge variant="danger">Revoked</Badge>
            : undefined
      }
    >
      <div className="mt-2 grid gap-2">
        {certificate.holder_institution && <p className="text-sm">{certificate.holder_institution}</p>}
        <p className="text-sm text-ba-text-muted">
          {certificate.certificate_url ? (
            <a
              href={toAdminCredentialFileUrl(certificate.certificate_url) || "#"}
              target="_blank"
              rel="noopener noreferrer"
              className="underline text-ba-navy-800 hover:text-ba-navy-700"
            >
              View attached file
            </a>
          ) : (
            "No file attached"
          )}
        </p>
        {(certificate.code_change_history ?? (certificate.previous_code ? [{
          previousCode: certificate.previous_code,
          newCode: certificate.certificate_code,
          changedByRole: certificate.code_changed_by_role ?? "admin",
          changedAt: certificate.code_changed_at,
        }] : [])).map((change, index) => (
          <p key={`${change.previousCode}-${change.changedAt ?? index}`} className="text-sm">
            Code changed: {change.previousCode} to {change.newCode} · {change.changedByRole} role ·{" "}
            {change.changedAt ? formatTimestampUtc(change.changedAt) : "Date not recorded"}
          </p>
        ))}
        <p className="text-sm">
          {[certificate.trainer_name, certificate.hours ? `${certificate.hours} hours` : "", certificate.result, certificate.location, certificate.signature_name]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {certificate.revoked_at ? (
          <p className="ba-body text-ba-danger">
            Revoked — this certificate code and details can no longer be changed.
          </p>
        ) : (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Input value={code} maxLength={64} onChange={(event) => setCode(event.target.value)} aria-label="Certificate code" />
            <Button size="sm" disabled={isSavingCode || !code.trim()} loading={isSavingCode} onClick={() => { void updateCode(); }}>Change code</Button>
          </div>
        )}
        {codeMessage && <p role="alert" className="ba-body text-ba-danger">{codeMessage}</p>}
        <EditHistoryList entries={certificate.edit_history} />
        {isEditing ? (
          <div className="mt-2 grid grid-cols-1 gap-3 rounded-ba-sm border border-ba-border bg-ba-surface-2 p-3 md:grid-cols-2">
            {!certificate.student_id && (
              <FormField id={`edit-cert-holder-${certificate.id}`} label="Holder name">
                <Input id={`edit-cert-holder-${certificate.id}`} value={editHolderName} maxLength={200} onChange={(event) => setEditHolderName(event.target.value)} />
              </FormField>
            )}
            <FormField id={`edit-cert-course-${certificate.id}`} label="Course name">
              <Input id={`edit-cert-course-${certificate.id}`} value={editCourseName} maxLength={200} onChange={(event) => setEditCourseName(event.target.value)} />
            </FormField>
            <FormField id={`edit-cert-inst-${certificate.id}`} label="Institution">
              <Input id={`edit-cert-inst-${certificate.id}`} value={editInstitution} maxLength={200} onChange={(event) => setEditInstitution(event.target.value)} />
            </FormField>
            <FormField id={`edit-cert-trainer-${certificate.id}`} label="Trainer name">
              <Input id={`edit-cert-trainer-${certificate.id}`} value={editTrainer} maxLength={200} onChange={(event) => setEditTrainer(event.target.value)} />
            </FormField>
            <FormField id={`edit-cert-hours-${certificate.id}`} label="Hours" error={editHours ? validateHours(editHours) : null}>
              <Input id={`edit-cert-hours-${certificate.id}`} type="text" inputMode="decimal" value={editHours} onChange={(event) => setEditHours(event.target.value)} hasError={Boolean(editHours && validateHours(editHours))} />
            </FormField>
            <FormField id={`edit-cert-result-${certificate.id}`} label="Result">
              <Input id={`edit-cert-result-${certificate.id}`} value={editResult} maxLength={200} onChange={(event) => setEditResult(event.target.value)} />
            </FormField>
            <FormField id={`edit-cert-location-${certificate.id}`} label="Location">
              <Input id={`edit-cert-location-${certificate.id}`} value={editLocation} maxLength={200} onChange={(event) => setEditLocation(event.target.value)} />
            </FormField>
            <FormField id={`edit-cert-sig-${certificate.id}`} label="Signature name">
              <Input id={`edit-cert-sig-${certificate.id}`} value={editSignature} maxLength={200} onChange={(event) => setEditSignature(event.target.value)} />
            </FormField>
            <div className="md:col-span-2">
              <FormField id={`edit-cert-file-${certificate.id}-file`} label="Replace certificate file" hint="Optional. PDF, JPG, PNG or WebP, up to 4 MB.">
                <FileDrop
                  id={`edit-cert-file-${certificate.id}`}
                  label="Replace certificate file"
                  urlValue=""
                  previewSrc={toAdminCredentialFileUrl(certificate.certificate_url) || "/logo.webp"}
                  selectedFileName={editFile?.name ?? null}
                  accept="application/pdf,image/jpeg,image/png,image/webp"
                  showPreview={false}
                  showUrlInput={false}
                  showLabel={false}
                  chooseLabel="Choose file"
                  disabled={isSavingEdit}
                  onUrlChange={() => {}}
                  onFileSelect={setEditFile}
                  onRemove={() => setEditFile(null)}
                />
              </FormField>
            </div>
            {editError && <p role="alert" className="md:col-span-2 ba-body text-ba-danger">{editError}</p>}
            <div className="md:col-span-2 flex flex-wrap gap-2">
              <Button variant="primary" size="sm" loading={isSavingEdit} onClick={() => { void saveEdit(); }}>
                {isSavingEdit ? "Saving…" : "Save changes"}
              </Button>
              <Button variant="ghost" size="sm" disabled={isSavingEdit} onClick={() => { setIsEditing(false); setEditError(""); setEditFile(null); }}>
                Cancel
              </Button>
            </div>
          </div>
        ) : null}
      </div>
      {rowStatus && (
        <p
          role={rowStatus.kind === "error" ? "alert" : "status"}
          aria-live={rowStatus.kind === "error" ? "assertive" : "polite"}
          className={
            rowStatus.kind === "error"
              ? "mt-2 ba-body text-ba-danger"
              : rowStatus.kind === "success"
                ? "mt-2 ba-body text-ba-success"
                : "mt-2 ba-body text-ba-text-muted"
          }
        >
          {rowStatus.message}
        </p>
      )}
      {error && !rowStatus && <p role="alert" className="mt-2 ba-body text-ba-danger">{error}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          variant="secondary"
          disabled={isRevoking || Boolean(certificate.revoked_at)}
          onClick={() => { setIsEditing((prev) => !prev); setEditError(""); }}
        >
          {certificate.revoked_at ? "Editing locked" : isEditing ? "Close editor" : "Edit"}
        </Button>
        <Button
          variant="danger"
          disabled={Boolean(certificate.revoked_at)}
          loading={isRevoking}
          onClick={() => {
            setError("");
            setConfirmOpen(true);
          }}
        >
          {certificate.revoked_at ? "Revoked" : isRevoking ? "Revoking…" : "Revoke"}
        </Button>
        {certificate.archived_at ? (
          <Button
            variant="secondary"
            loading={isArchiving}
            onClick={() => { void toggleArchive(); }}
          >
            Restore
          </Button>
        ) : (
          <Button
            variant="ghost"
            disabled={isArchiving}
            onClick={() => { setError(""); setArchiveConfirmOpen(true); }}
          >
            Archive
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={archiveConfirmOpen}
        title={`Archive certificate ${certificate.certificate_code}?`}
        body="This removes the certificate from the working list and stops its code from verifying as valid. You can restore it at any time."
        confirmLabel="Archive certificate"
        loading={isArchiving}
        error={error || null}
        onCancel={() => { if (!isArchiving) { setArchiveConfirmOpen(false); setError(""); } }}
        onConfirm={() => { void toggleArchive(); }}
      />
      <ConfirmDialog
        open={confirmOpen}
        title={`Revoke certificate ${certificate.certificate_code}?`}
        body="This marks the certificate as revoked on public verification. You can optionally record a reason below."
        confirmLabel="Revoke certificate"
        loading={isRevoking}
        error={error || null}
        onCancel={() => {
          if (isRevoking) return;
          setConfirmOpen(false);
          setError("");
        }}
        onConfirm={() => { void revoke(); }}
      >
        <FormField id={`revoke-cert-reason-${certificate.id}`} label="Reason (optional)">
          <Input
            id={`revoke-cert-reason-${certificate.id}`}
            value={revokeReason}
            maxLength={500}
            onChange={(event) => setRevokeReason(event.target.value)}
            placeholder="e.g. Issued in error"
          />
        </FormField>
      </ConfirmDialog>
    </Card>
  );
}

function MembershipCardRow({
  card,
  onUpdate,
}: {
  card: CardOption;
  onUpdate?: (id: string, patch: Partial<CardOption>) => void;
}) {
  const router = useRouter();
  const [isRevoking, setIsRevoking] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [revokeReason, setRevokeReason] = useState("");
  const [error, setError] = useState("");
  const [code, setCode] = useState(card.card_code);
  const [codeMessage, setCodeMessage] = useState("");
  const [isSavingCode, setIsSavingCode] = useState(false);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoMessage, setPhotoMessage] = useState("");
  const [isSavingPhoto, setIsSavingPhoto] = useState(false);
  const [isRemovingPhoto, setIsRemovingPhoto] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [isArchiving, setIsArchiving] = useState(false);
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false);
  const [editError, setEditError] = useState("");
  const [rowStatus, setRowStatus] = useState<{ kind: "pending" | "success" | "error"; message: string } | null>(null);
  const [editHolderName, setEditHolderName] = useState(card.student_name);

  const toggleArchive = async () => {
    setIsArchiving(true);
    setError("");
    setRowStatus({
      kind: "pending",
      message: card.archived_at
        ? "Restoring membership card — please wait…"
        : "Archiving membership card — updating record on the server, please wait…",
    });
    try {
      const result = card.archived_at
        ? await restoreMembershipCard({ cardId: card.id })
        : await archiveMembershipCard({ cardId: card.id });
      if (result.success) {
        setArchiveConfirmOpen(false);
        const nextArchivedAt = card.archived_at ? null : (result.archivedAt ?? new Date().toISOString());
        onUpdate?.(card.id, { archived_at: nextArchivedAt });
        setRowStatus({
          kind: "success",
          message: card.archived_at ? "Membership card restored." : "Membership card archived.",
        });
        router.refresh();
      } else {
        const msg = card.archived_at
          ? "The membership card could not be restored. Please try again."
          : "The membership card could not be archived. Please try again.";
        setError(msg);
        setRowStatus({ kind: "error", message: msg });
      }
    } catch {
      const msg = "The membership card archive state could not be updated. Please try again.";
      setError(msg);
      setRowStatus({ kind: "error", message: msg });
    } finally {
      setIsArchiving(false);
    }
  };
  const [editInstitution, setEditInstitution] = useState(card.holder_institution ?? "");
  const [editProgramme, setEditProgramme] = useState(card.programme ?? "");
  const [editMemberSince, setEditMemberSince] = useState(card.member_since ? String(card.member_since).slice(0, 10) : "");
  const [editValidityEnd, setEditValidityEnd] = useState(card.validity_end ? String(card.validity_end).slice(0, 10) : "");
  const [editPhotoFile, setEditPhotoFile] = useState<File | null>(null);

  const editMemberSinceError = editMemberSince && !ISO_DATE_RE.test(editMemberSince) ? "Enter a valid date (dd/mm/yyyy)." : null;
  const editValidityEndError = editValidityEnd && !ISO_DATE_RE.test(editValidityEnd) ? "Enter a valid date (dd/mm/yyyy)." : null;

  const saveEdit = async () => {
    if (editMemberSinceError || editValidityEndError) {
      setEditError(editMemberSinceError || editValidityEndError || "Enter a valid date (dd/mm/yyyy).");
      return;
    }
    setIsSavingEdit(true);
    setEditError("");
    setRowStatus({ kind: "pending", message: "Saving changes — please wait…" });
    try {
      const result = await updateMembershipCard({
        cardId: card.id,
        holderName: card.student_id ? undefined : editHolderName,
        holderInstitution: editInstitution || null,
        programme: editProgramme || null,
        memberSince: editMemberSince || null,
        validityEnd: editValidityEnd || null,
        photoFile: editPhotoFile,
      });
      if (result.success) {
        setEditPhotoFile(null);
        setIsEditing(false);
        if (result.updated) {
          onUpdate?.(card.id, {
            ...(result.updated.student_name ? { student_name: result.updated.student_name } : {}),
            holder_institution: result.updated.holder_institution,
            programme: result.updated.programme,
            member_since: result.updated.member_since,
            validity_end: result.updated.validity_end,
            photo_url: result.updated.photo_url,
            edit_history: result.updated.edit_history as CredentialEditEntry[],
          });
        }
        setRowStatus({ kind: "success", message: "Membership card changes saved." });
        router.refresh();
      } else {
        const msg = formatCredentialActionError(result.error, "The membership card could not be updated. Please try again.");
        setEditError(msg);
        setRowStatus({ kind: "error", message: msg });
      }
    } catch (err) {
      if (handleStaleServerAction(err, setRowStatus)) return;
      console.error("MEMBERSHIP_CARD_UPDATE_FAILED", err);
      const msg = "The membership card could not be updated. Please try again.";
      setEditError(msg);
      setRowStatus({ kind: "error", message: msg });
    } finally {
      setIsSavingEdit(false);
    }
  };

  const revoke = async () => {
    if (isRevoking || card.revoked_at) return;
    setIsRevoking(true);
    setError("");
    setRowStatus({
      kind: "pending",
      message: "Revoking membership card — updating record on the server, please wait…",
    });
    try {
      const result = await revokeMembershipCard({
        cardId: card.id,
        reason: revokeReason.trim() || undefined,
      });
      if (result.success) {
        setConfirmOpen(false);
        setRevokeReason("");
        onUpdate?.(card.id, {
          revoked_at: result.revokedAt ?? new Date().toISOString(),
        });
        setRowStatus({ kind: "success", message: "Membership card revoked." });
        router.refresh();
      } else {
        const msg = revokeErrorMessage(result.error);
        setError(revokeErrorMessage(result.error));
        setRowStatus({ kind: "error", message: msg });
      }
    } catch (err) {
      if (handleStaleServerAction(err, setRowStatus)) return;
      console.error("MEMBERSHIP_CARD_REVOKE_FAILED", err);
      const msg = "The membership card could not be revoked. Please try again.";
      setError(msg);
      setRowStatus({ kind: "error", message: msg });
    } finally {
      setIsRevoking(false);
    }
  };

  const updateCode = async () => {
    setIsSavingCode(true);
    setCodeMessage("");
    try {
      const result = await changeCredentialCode({
        kind: "membership-card",
        credentialId: card.id,
        code,
      });
      if (result.success) {
        router.refresh();
      } else {
        setCodeMessage(changeCodeErrorMessage(result.error));
      }
    } catch {
      setCodeMessage("The membership number could not be changed. Please try again.");
    } finally {
      setIsSavingCode(false);
    }
  };

  const updatePhoto = async () => {
    if (!photoFile) return;
    setIsSavingPhoto(true);
    setPhotoMessage("");
    try {
      const result = await replaceMembershipCardPhoto({ cardId: card.id, photoFile });
      if (result.success) {
        setPhotoFile(null);
        router.refresh();
      } else {
        setPhotoMessage("The member photo could not be replaced. Please try again.");
      }
    } catch {
      setPhotoMessage("The member photo could not be replaced. Please try again.");
    } finally {
      setIsSavingPhoto(false);
    }
  };

  const removePhoto = async () => {
    if (!card.photo_url || isRemovingPhoto) return;
    setIsRemovingPhoto(true);
    setPhotoMessage("");
    try {
      const result = await removeMembershipCardPhoto({ cardId: card.id });
      if (result.success) {
        router.refresh();
      } else {
        setPhotoMessage("The member photo could not be removed. Please try again.");
      }
    } catch {
      setPhotoMessage("The member photo could not be removed. Please try again.");
    } finally {
      setIsRemovingPhoto(false);
    }
  };

  return (
    <Card
      title={card.student_name}
      description={`${card.card_code} — ${card.validity_end ? `Valid until ${formatDateOnly(card.validity_end)}` : "No expiry date"}`}
      action={card.archived_at ? <Badge variant="warning">Archived</Badge> : card.revoked_at ? <Badge variant="danger">Revoked</Badge> : undefined}
    >
      <div className="mt-2 grid gap-2">
        {card.programme && <p className="text-sm font-medium text-ba-text">Programme: {card.programme}</p>}
        {card.holder_institution && <p className="text-sm">{card.holder_institution}</p>}
        {card.member_since && <p className="text-sm">Member since {formatDateOnly(card.member_since)}</p>}
        {(card.code_change_history ?? (card.previous_code ? [{
          previousCode: card.previous_code,
          newCode: card.card_code,
          changedByRole: card.code_changed_by_role ?? "admin",
          changedAt: card.code_changed_at,
        }] : [])).map((change, index) => (
          <p key={`${change.previousCode}-${change.changedAt ?? index}`} className="text-sm">
            Code changed: {change.previousCode} to {change.newCode} · {change.changedByRole} role ·{" "}
            {change.changedAt ? formatTimestampUtc(change.changedAt) : "Date not recorded"}
          </p>
        ))}
        {card.revoked_at ? (
          <p className="ba-body text-ba-danger">
            Revoked — this membership card code can no longer be changed.
          </p>
        ) : (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Input value={code} maxLength={64} onChange={(event) => setCode(event.target.value)} aria-label="Membership code" />
            <Button size="sm" disabled={isSavingCode || !code.trim()} loading={isSavingCode} onClick={() => { void updateCode(); }}>Change code</Button>
          </div>
        )}
        {codeMessage && <p role="alert" className="ba-body text-ba-danger">{codeMessage}</p>}
        <div className="grid gap-2">
          <PhotoUploadControl
            id={`card-photo-${card.id}`}
            file={photoFile}
            photoUrl={toAdminCredentialFileUrl(card.photo_url)}
            onFileChange={setPhotoFile}
            onRemoveCurrentPhoto={() => { void removePhoto(); }}
            disabled={isSavingPhoto || isRemovingPhoto}
          />
          <Button fullWidth size="sm" disabled={isSavingPhoto || !photoFile} loading={isSavingPhoto} onClick={() => { void updatePhoto(); }}>Replace photo</Button>
        </div>
        {photoMessage && <p role="alert" className="text-sm">{photoMessage}</p>}
        <EditHistoryList entries={card.edit_history} />
        {isEditing ? (
          <div className="mt-2 grid grid-cols-1 gap-3 rounded-ba-sm border border-ba-border bg-ba-surface-2 p-3 md:grid-cols-2">
            {!card.student_id && (
              <FormField id={`edit-card-holder-${card.id}`} label="Holder name">
                <Input id={`edit-card-holder-${card.id}`} value={editHolderName} maxLength={200} onChange={(event) => setEditHolderName(event.target.value)} />
              </FormField>
            )}
            <FormField id={`edit-card-inst-${card.id}`} label="Institution">
              <Input id={`edit-card-inst-${card.id}`} value={editInstitution} maxLength={200} onChange={(event) => setEditInstitution(event.target.value)} />
            </FormField>
            <FormField id={`edit-card-prog-${card.id}`} label="Programme">
              <Input id={`edit-card-prog-${card.id}`} value={editProgramme} maxLength={200} onChange={(event) => setEditProgramme(event.target.value)} placeholder="e.g. Door Supervisor" />
            </FormField>
            <FormField id={`edit-card-since-${card.id}`} label="Member since" error={editMemberSinceError}>
              <Input id={`edit-card-since-${card.id}`} type="date" value={editMemberSince} hasError={Boolean(editMemberSinceError)} onChange={(event) => setEditMemberSince(event.target.value)} />
            </FormField>
            <FormField id={`edit-card-expiry-${card.id}`} label="Expiry date" error={editValidityEndError}>
              <Input id={`edit-card-expiry-${card.id}`} type="date" value={editValidityEnd} hasError={Boolean(editValidityEndError)} onChange={(event) => setEditValidityEnd(event.target.value)} />
            </FormField>
            <div className="md:col-span-2">
              <FormField id={`edit-card-photo-${card.id}-file`} label="Replace member photo" hint="Optional. JPG, PNG or WebP, up to 4 MB.">
                <PhotoUploadControl
                  id={`edit-card-photo-${card.id}`}
                  file={editPhotoFile}
                  photoUrl={toAdminCredentialFileUrl(card.photo_url)}
                  onFileChange={setEditPhotoFile}
                  showControlLabel={false}
                  disabled={isSavingEdit}
                />
              </FormField>
            </div>
            {editError && <p role="alert" className="md:col-span-2 ba-body text-ba-danger">{editError}</p>}
            <div className="md:col-span-2 flex flex-wrap gap-2">
              <Button variant="primary" size="sm" loading={isSavingEdit} onClick={() => { void saveEdit(); }}>
                {isSavingEdit ? "Saving…" : "Save changes"}
              </Button>
              <Button variant="ghost" size="sm" disabled={isSavingEdit} onClick={() => { setIsEditing(false); setEditError(""); setEditPhotoFile(null); }}>
                Cancel
              </Button>
            </div>
          </div>
        ) : null}
      </div>
      {rowStatus && (
        <p
          role={rowStatus.kind === "error" ? "alert" : "status"}
          aria-live={rowStatus.kind === "error" ? "assertive" : "polite"}
          className={
            rowStatus.kind === "error"
              ? "mt-2 ba-body text-ba-danger"
              : rowStatus.kind === "success"
                ? "mt-2 ba-body text-ba-success"
                : "mt-2 ba-body text-ba-text-muted"
          }
        >
          {rowStatus.message}
        </p>
      )}
      {error && !rowStatus && <p role="alert" className="mt-2 ba-body text-ba-danger">{error}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          variant="secondary"
          disabled={isRevoking || Boolean(card.revoked_at)}
          onClick={() => { setIsEditing((prev) => !prev); setEditError(""); }}
        >
          {card.revoked_at ? "Editing locked" : isEditing ? "Close editor" : "Edit"}
        </Button>
        <Button
          variant="danger"
          disabled={Boolean(card.revoked_at)}
          loading={isRevoking}
          onClick={() => {
            setError("");
            setConfirmOpen(true);
          }}
        >
          {card.revoked_at ? "Revoked" : isRevoking ? "Revoking…" : "Revoke"}
        </Button>
        {card.archived_at ? (
          <Button
            variant="secondary"
            loading={isArchiving}
            onClick={() => { void toggleArchive(); }}
          >
            Restore
          </Button>
        ) : (
          <Button
            variant="ghost"
            disabled={isArchiving}
            onClick={() => { setError(""); setArchiveConfirmOpen(true); }}
          >
            Archive
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={archiveConfirmOpen}
        title={`Archive membership card ${card.card_code}?`}
        body="This removes the membership card from the working list and stops its code from verifying as valid. You can restore it at any time."
        confirmLabel="Archive card"
        loading={isArchiving}
        error={error || null}
        onCancel={() => { if (!isArchiving) { setArchiveConfirmOpen(false); setError(""); } }}
        onConfirm={() => { void toggleArchive(); }}
      />
      <ConfirmDialog
        open={confirmOpen}
        title={`Revoke membership card ${card.card_code}?`}
        body="This marks the membership card as revoked on public verification. You can optionally record a reason below."
        confirmLabel="Revoke card"
        loading={isRevoking}
        error={error || null}
        onCancel={() => {
          if (isRevoking) return;
          setConfirmOpen(false);
          setError("");
        }}
        onConfirm={() => { void revoke(); }}
      >
        <FormField id={`revoke-card-reason-${card.id}`} label="Reason (optional)">
          <Input
            id={`revoke-card-reason-${card.id}`}
            value={revokeReason}
            maxLength={500}
            onChange={(event) => setRevokeReason(event.target.value)}
            placeholder="e.g. Expired or replaced"
          />
        </FormField>
      </ConfirmDialog>
    </Card>
  );
}

export function CertificatesAdmin({ courses, certificates }: { courses: CourseOption[]; certificates: CertificateOption[] }) {
  const [holderType, setHolderType] = useState<"existing-student" | "new-person">("existing-student");
  const [studentId, setStudentId] = useState("");
  const [holderName, setHolderName] = useState("");
  const [holderInstitution, setHolderInstitution] = useState("");
  const [linkType, setLinkType] = useState<"course" | "name" | "none">("course");
  const [courseId, setCourseId] = useState("");
  const [courseName, setCourseName] = useState("");
  const [trainerName, setTrainerName] = useState("");
  const [hours, setHours] = useState("");
  const [result, setResult] = useState("");
  const [location, setLocation] = useState("");
  const [signatureName, setSignatureName] = useState("");
  const [certificateFile, setCertificateFile] = useState<File | null>(null);
  const [codeMode, setCodeMode] = useState<"generate" | "custom">("generate");
  const [customCode, setCustomCode] = useState("");
  const [feedback, setFeedback] = useState<{ kind: "error" | "success"; message: string } | null>(null);
  const feedbackRef = useRef<HTMLDivElement | null>(null);
  const [submittedOnce, setSubmittedOnce] = useState(false);
  const [pending, startTransition] = useTransition();

  const fieldErrors = validateCertificateFields({
    holderType,
    studentId,
    holderName,
    holderInstitution,
    linkType,
    courseId,
    courseName,
    trainerName,
    hours,
    result,
    location,
    signatureName,
    certificateFile,
    codeMode,
    customCode,
  });
  const hasFieldErrors = Object.keys(fieldErrors).length > 0;
  const visibleError = (key: string) => {
    if (key === "hours" && hours !== "") return fieldErrors.hours ?? null;
    if (key === "certificateFile" && certificateFile) return fieldErrors.certificateFile ?? null;
    return submittedOnce ? fieldErrors[key] ?? null : null;
  };

  useEffect(() => {
    if (feedback) {
      feedbackRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [feedback]);

  const issue = () => {
    setSubmittedOnce(true);
    if (hasFieldErrors) {
      setFeedback({ kind: "error", message: "Check the highlighted fields and try again." });
      return;
    }
    startTransition(async () => {
    if (linkType === "none" && !window.confirm("Issue this certificate without linking it to a course?")) {
      return;
    }
    setFeedback(null);
    const courseLink = linkType === "course"
      ? { linkType: "course" as const, courseId }
      : linkType === "name"
        ? { linkType: "name" as const, courseName }
        : { linkType: "none" as const };
    const response = await issueCertificate({
      holderType,
      studentId: holderType === "existing-student" ? studentId : undefined,
      holderName: holderType === "new-person" ? holderName : undefined,
      holderInstitution: holderInstitution || null,
      courseLink,
      trainerName: trainerName || null,
      hours: hours ? Number(hours) : null,
      result: result || null,
      location: location || null,
      signatureName: signatureName || null,
      certificateFile,
      codeMode,
      customCode: codeMode === "custom" ? customCode : undefined,
    });
    if (response.success) {
      setCertificateFile(null);
      setSubmittedOnce(false);
      setFeedback({ kind: "success", message: `Issued ${response.certificateCode ?? ""}`.trim() });
    } else {
      setFeedback({ kind: "error", message: issueErrorMessage(response.error) });
    }
  });
  };

  const [showArchived, setShowArchived] = useState(false);
  const [certPatches, setCertPatches] = useState<Record<string, Partial<CertificateOption>>>({});
  const updateCertItem = (id: string, patch: Partial<CertificateOption>) => {
    setCertPatches((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }));
  };
  const certList = certificates.map((item) =>
    certPatches[item.id] ? { ...item, ...certPatches[item.id] } : item
  );
  const activeCertificates = certList.filter((c) => !c.archived_at);
  const archivedCertificates = certList.filter((c) => Boolean(c.archived_at));

  return (
    <div>
      <PageHeader title="Certificates" description="Issue, edit, archive and revoke certificates." />
      <Card title="Issue certificate">
        <div className="grid min-w-0 grid-cols-1 gap-3 md:grid-cols-2">
          <div className="min-w-0 md:col-span-2">
            <FormField id="certificate-holder-type" label="Holder type">
              <Select id="certificate-holder-type" value={holderType} onChange={(event) => {
                setStudentId("");
                setHolderType(event.target.value as "existing-student" | "new-person");
              }}>
                <option value="existing-student">Existing student</option>
                <option value="new-person">New person, no account</option>
              </Select>
            </FormField>
          </div>
          {holderType === "existing-student" ? (
            <div className="min-w-0 md:col-span-2">
              <FormField
                id="certificate-student-search"
                label="Student search"
                error={visibleError("studentId")}
              >
                <StudentPicker
                  inputId="certificate-student-search"
                  onSelect={setStudentId}
                  disabled={pending}
                />
              </FormField>
            </div>
          ) : (
            <div className="min-w-0">
              <FormField id="certificate-holder-name" label="Holder name" error={visibleError("holderName")}>
                <Input id="certificate-holder-name" value={holderName} onChange={(event) => setHolderName(event.target.value)} maxLength={200} />
              </FormField>
            </div>
          )}
          <div className={holderType === "existing-student" ? "min-w-0 md:col-span-2" : "min-w-0"}>
            <FormField id="certificate-institution" label="Institution" error={visibleError("holderInstitution")}>
              <Input id="certificate-institution" value={holderInstitution} onChange={(event) => setHolderInstitution(event.target.value)} maxLength={200} />
            </FormField>
          </div>
          <div className="min-w-0 md:col-span-2">
            <FormField id="certificate-course-link" label="Course link">
              <Select id="certificate-course-link" value={linkType} onChange={(event) => setLinkType(event.target.value as "course" | "name" | "none")}>
                <option value="course">Choose an existing course</option>
                <option value="name">Enter a course name</option>
                <option value="none">No course</option>
              </Select>
            </FormField>
            {linkType === "none" && (
              <p role="status" className="mt-2 text-sm">
                This certificate will be issued without a course link.
              </p>
            )}
          </div>
          {linkType === "course" && (
            <div className="min-w-0 md:col-span-2">
              <FormField id="certificate-course" label="Course" error={visibleError("courseId")}>
                <Select id="certificate-course" value={courseId} onChange={(event) => setCourseId(event.target.value)}>
                  <option value="">Select a course</option>
                  {courses.map((course) => <option key={course.id} value={course.id}>{course.title}</option>)}
                </Select>
              </FormField>
            </div>
          )}
          {linkType === "name" && (
            <div className="min-w-0 md:col-span-2">
              <FormField id="certificate-course-name" label="Course or qualification name" error={visibleError("courseName")}>
                <Input id="certificate-course-name" value={courseName} onChange={(event) => setCourseName(event.target.value)} maxLength={200} />
              </FormField>
            </div>
          )}
          <div className="min-w-0">
            <FormField id="certificate-trainer" label="Trainer name" error={visibleError("trainerName")}>
              <Input id="certificate-trainer" value={trainerName} onChange={(event) => setTrainerName(event.target.value)} maxLength={200} />
            </FormField>
          </div>
          <div className="min-w-0">
            <FormField id="certificate-hours" label="Hours" error={visibleError("hours")}>
              <Input id="certificate-hours" type="text" inputMode="decimal" value={hours} onChange={(event) => setHours(event.target.value)} hasError={Boolean(visibleError("hours"))} />
            </FormField>
          </div>
          <div className="min-w-0">
            <FormField id="certificate-result" label="Result" error={visibleError("result")}>
              <Input id="certificate-result" value={result} onChange={(event) => setResult(event.target.value)} maxLength={200} />
            </FormField>
          </div>
          <div className="min-w-0">
            <FormField id="certificate-location" label="Location" error={visibleError("location")}>
              <Input id="certificate-location" value={location} onChange={(event) => setLocation(event.target.value)} maxLength={200} />
            </FormField>
          </div>
          <div className="min-w-0">
            <FormField id="certificate-signature" label="Signature name" error={visibleError("signatureName")}>
              <Input id="certificate-signature" value={signatureName} onChange={(event) => setSignatureName(event.target.value)} maxLength={200} />
            </FormField>
          </div>
          <div className="min-w-0 md:col-span-2">
            <FormField
              id="certificate-file-file"
              label="Certificate file"
              hint="Optional. PDF, JPG, PNG or WebP, up to 4 MB."
              error={visibleError("certificateFile")}
            >
              <FileDrop
                id="certificate-file"
                label="Certificate file"
                urlValue=""
                previewSrc="/logo.webp"
                selectedFileName={certificateFile?.name ?? null}
                accept="application/pdf,image/jpeg,image/png,image/webp"
                showPreview={false}
                showUrlInput={false}
                showLabel={false}
                chooseLabel="Choose file"
                disabled={pending}
                onUrlChange={() => {}}
                onFileSelect={setCertificateFile}
                onRemove={() => setCertificateFile(null)}
              />
            </FormField>
          </div>
          <div className="min-w-0 md:col-span-2">
            <FormField id="certificate-code-mode" label="Certificate code">
              <Select id="certificate-code-mode" value={codeMode} onChange={(event) => setCodeMode(event.target.value as "generate" | "custom")}>
                <option value="generate">Generate code automatically</option>
                <option value="custom">Enter code</option>
              </Select>
            </FormField>
          </div>
          {codeMode === "custom" && (
            <div className="min-w-0 md:col-span-2">
              <FormField id="certificate-custom-code" label="Custom certificate code" error={visibleError("customCode")}>
                <Input id="certificate-custom-code" value={customCode} onChange={(event) => setCustomCode(event.target.value)} maxLength={64} />
              </FormField>
            </div>
          )}
          <div className="min-w-0 md:col-span-2 grid gap-3">
            <FormFeedback feedback={feedback} feedbackRef={feedbackRef} />
            {getDisabledIssueReason(fieldErrors) && !pending && (
              <p role="status" aria-live="polite" className="ba-body text-ba-text-muted">
                {getDisabledIssueReason(fieldErrors)}
              </p>
            )}
            <Button
              fullWidth
              variant="primary"
              loading={pending}
              onClick={issue}
              disabled={isCertificateIssueDisabled({
                pending,
                holderType,
                studentId,
                holderName,
                linkType,
                courseId,
                courseName,
                codeMode,
                customCode,
              }) || Boolean(fieldErrors.hours) || Boolean(fieldErrors.certificateFile)}
            >
              {pending ? "Issuing certificate…" : "Issue certificate"}
            </Button>
          </div>
        </div>
      </Card>
      <section className="mt-6 flex flex-col gap-3" aria-labelledby="issued-certificates-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="issued-certificates-heading" className="ba-title text-ba-text">
            Issued certificates
          </h2>
          {archivedCertificates.length > 0 && (
            <Button variant="ghost" size="sm" onClick={() => setShowArchived((prev) => !prev)}>
              {showArchived ? "Hide archived" : `Show archived (${archivedCertificates.length})`}
            </Button>
          )}
        </div>
        {activeCertificates.length === 0 ? (
          <Card
            title="No certificates yet"
            description="Issue your first certificate using the form above."
          />
        ) : (
          <div className="space-y-2">
            {activeCertificates.map((certificate) => (
              <div key={certificate.id} id={`cert-${certificate.id}`} className="scroll-mt-24">
                <CertificateRow certificate={certificate} onUpdate={updateCertItem} />
              </div>
            ))}
          </div>
        )}
        {showArchived && archivedCertificates.length > 0 && (
          <div className="mt-4 flex flex-col gap-2">
            <h3 className="ba-label text-ba-text-muted">Archived certificates</h3>
            {archivedCertificates.map((certificate) => (
              <CertificateRow key={certificate.id} certificate={certificate} onUpdate={updateCertItem} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export function MembershipCardsAdmin({ cards }: { cards: CardOption[] }) {
  const [holderType, setHolderType] = useState<"existing-student" | "new-person">("existing-student");
  const [studentId, setStudentId] = useState("");
  const [holderName, setHolderName] = useState("");
  const [holderInstitution, setHolderInstitution] = useState("");
  const [programme, setProgramme] = useState("");
  const [validityEnd, setValidityEnd] = useState("");
  const [memberSince, setMemberSince] = useState("");
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [codeMode, setCodeMode] = useState<"generate" | "custom">("generate");
  const [customCode, setCustomCode] = useState("");
  const [feedback, setFeedback] = useState<{ kind: "error" | "success"; message: string } | null>(null);
  const feedbackRef = useRef<HTMLDivElement | null>(null);
  const [submittedOnce, setSubmittedOnce] = useState(false);
  const [pending, startTransition] = useTransition();

  const fieldErrors = validateMembershipCardFields({
    holderType,
    studentId,
    holderName,
    holderInstitution,
    memberSince,
    validityEnd,
    photoFile,
    codeMode,
    customCode,
  });
  const hasFieldErrors = Object.keys(fieldErrors).length > 0;
  const visibleError = (key: string) => {
    if (key === "photoFile" && photoFile) return fieldErrors.photoFile ?? null;
    return submittedOnce ? fieldErrors[key] ?? null : null;
  };

  useEffect(() => {
    if (feedback) {
      feedbackRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [feedback]);

  const issue = () => {
    setSubmittedOnce(true);
    if (hasFieldErrors) {
      setFeedback({ kind: "error", message: "Check the highlighted fields and try again." });
      return;
    }
    startTransition(async () => {
    setFeedback(null);
    const response = await issueMembershipCard({
      holderType,
      studentId: holderType === "existing-student" ? studentId : undefined,
      holderName: holderType === "new-person" ? holderName : undefined,
      holderInstitution: holderInstitution || null,
      programme: programme || null,
      validityEnd: validityEnd || null,
      memberSince: memberSince || null,
      photoFile,
      codeMode,
      customCode: codeMode === "custom" ? customCode : undefined,
    });
    if (response.success) {
      setPhotoFile(null);
      setSubmittedOnce(false);
      setFeedback({ kind: "success", message: `Issued ${response.cardCode ?? ""}`.trim() });
    } else {
      setFeedback({ kind: "error", message: issueErrorMessage(response.error) });
    }
  });
  };

  const [showArchived, setShowArchived] = useState(false);
  const [cardPatches, setCardPatches] = useState<Record<string, Partial<CardOption>>>({});
  const updateCardItem = (id: string, patch: Partial<CardOption>) => {
    setCardPatches((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }));
  };
  const cardList = cards.map((item) =>
    cardPatches[item.id] ? { ...item, ...cardPatches[item.id] } : item
  );
  const activeCards = cardList.filter((c) => !c.archived_at);
  const archivedCards = cardList.filter((c) => Boolean(c.archived_at));

  return (
    <div>
      <PageHeader title="Membership cards" description="Issue, edit, archive and revoke membership cards." />
      <Card title="Issue membership card">
        <div className="grid min-w-0 grid-cols-1 gap-3 md:grid-cols-2">
          <div className="min-w-0 md:col-span-2">
            <FormField id="card-holder-type" label="Holder type">
              <Select id="card-holder-type" value={holderType} onChange={(event) => {
                setStudentId("");
                setHolderType(event.target.value as "existing-student" | "new-person");
              }}>
                <option value="existing-student">Existing student</option>
                <option value="new-person">New person, no account</option>
              </Select>
            </FormField>
          </div>
          {holderType === "existing-student" ? (
            <div className="min-w-0 md:col-span-2">
              <FormField id="card-student-search" label="Student search" error={visibleError("studentId")}>
                <StudentPicker
                  inputId="card-student-search"
                  onSelect={setStudentId}
                  disabled={pending}
                />
              </FormField>
            </div>
          ) : (
            <div className="min-w-0">
              <FormField id="card-holder-name" label="Holder name" error={visibleError("holderName")}>
                <Input id="card-holder-name" value={holderName} onChange={(event) => setHolderName(event.target.value)} maxLength={200} />
              </FormField>
            </div>
          )}
          <div className={holderType === "existing-student" ? "min-w-0 md:col-span-2" : "min-w-0"}>
            <FormField id="card-institution" label="Institution" error={visibleError("holderInstitution")}>
              <Input id="card-institution" value={holderInstitution} onChange={(event) => setHolderInstitution(event.target.value)} maxLength={200} />
            </FormField>
          </div>
          <div className="min-w-0 md:col-span-2">
            <FormField id="card-programme" label="Programme">
              <Input id="card-programme" value={programme} onChange={(event) => setProgramme(event.target.value)} maxLength={200} placeholder="e.g. Door Supervisor" />
            </FormField>
          </div>
          <div className="min-w-0">
            <FormField id="card-member-since" label="Member since" error={visibleError("memberSince")}>
              <Input id="card-member-since" type="date" value={memberSince} onChange={(event) => setMemberSince(event.target.value)} />
            </FormField>
          </div>
          <div className="min-w-0">
            <FormField id="card-expiry-date" label="Expiry date" error={visibleError("validityEnd")}>
              <Input id="card-expiry-date" type="date" value={validityEnd} onChange={(event) => setValidityEnd(event.target.value)} />
            </FormField>
          </div>
          <div className="min-w-0 md:col-span-2">
            <FormField
              id="card-member-photo-file"
              label="Member photo"
              hint="Optional. JPG, PNG or WebP, up to 4 MB."
              error={visibleError("photoFile")}
            >
              <PhotoUploadControl
                id="card-member-photo"
                file={photoFile}
                photoUrl={null}
                onFileChange={setPhotoFile}
                showControlLabel={false}
              />
            </FormField>
          </div>
          <div className="min-w-0 md:col-span-2">
            <FormField id="card-code-mode" label="Membership number">
              <Select id="card-code-mode" value={codeMode} onChange={(event) => setCodeMode(event.target.value as "generate" | "custom")}>
                <option value="generate">Generate code automatically</option>
                <option value="custom">Enter code</option>
              </Select>
            </FormField>
          </div>
          {codeMode === "custom" && (
            <div className="min-w-0 md:col-span-2">
              <FormField id="card-custom-code" label="Custom membership number" error={visibleError("customCode")}>
                <Input id="card-custom-code" value={customCode} onChange={(event) => setCustomCode(event.target.value)} maxLength={64} />
              </FormField>
            </div>
          )}
          <div className="min-w-0 md:col-span-2 grid gap-3">
            <FormFeedback feedback={feedback} feedbackRef={feedbackRef} />
            {getDisabledIssueReason(fieldErrors) && !pending && (
              <p role="status" aria-live="polite" className="ba-body text-ba-text-muted">
                {getDisabledIssueReason(fieldErrors)}
              </p>
            )}
            <Button fullWidth variant="primary" loading={pending} onClick={issue} disabled={pending || hasFieldErrors}>
              {pending ? "Issuing card…" : "Issue card"}
            </Button>
          </div>
        </div>
      </Card>
      <section className="mt-6 flex flex-col gap-3" aria-labelledby="issued-cards-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="issued-cards-heading" className="ba-title text-ba-text">
            Issued membership cards
          </h2>
          {archivedCards.length > 0 && (
            <Button variant="ghost" size="sm" onClick={() => setShowArchived((prev) => !prev)}>
              {showArchived ? "Hide archived" : `Show archived (${archivedCards.length})`}
            </Button>
          )}
        </div>
        {activeCards.length === 0 ? (
          <Card
            title="No membership cards yet"
            description="Issue your first membership card using the form above."
          />
        ) : (
          <div className="space-y-2">
            {activeCards.map((card) => (
              <div key={card.id} id={`card-${card.id}`} className="scroll-mt-24">
                <MembershipCardRow card={card} onUpdate={updateCardItem} />
              </div>
            ))}
          </div>
        )}
        {showArchived && archivedCards.length > 0 && (
          <div className="mt-4 flex flex-col gap-2">
            <h3 className="ba-label text-ba-text-muted">Archived membership cards</h3>
            {archivedCards.map((card) => (
              <MembershipCardRow key={card.id} card={card} onUpdate={updateCardItem} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
