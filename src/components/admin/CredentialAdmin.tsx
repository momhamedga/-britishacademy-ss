"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import {
  changeCredentialCode,
  issueCertificate,
  issueMembershipCard,
  removeMembershipCardPhoto,
  replaceMembershipCardPhoto,
  revokeCertificate,
  revokeMembershipCard,
  searchStudentsForCredentials,
} from "@/actions/credential-actions";
import PageHeader from "./ui/PageHeader";
import Card from "./ui/Card";
import Button from "./ui/Button";
import Input from "./ui/Input";
import Select from "./ui/Select";
import FormField from "./ui/FormField";
import {
  resolveCredentialStudentSearch,
  type CredentialStudentMatch,
} from "@/lib/credential-student-search";

type StudentOption = CredentialStudentMatch;
interface CourseOption { id: string; title: string }

interface CertificateOption {
  id: string;
  student_name: string;
  course_name: string;
  certificate_code: string;
  holder_institution: string | null;
  trainer_name: string | null;
  hours: number | string | null;
  result: string | null;
  location: string | null;
  signature_name: string | null;
  previous_code: string | null;
  code_changed_by: string | null;
  code_changed_at: string | null;
  revoked_at: string | null;
}

interface CardOption {
  id: string;
  student_name: string;
  card_code: string;
  validity_end: string | null;
  member_since: string | null;
  holder_institution: string | null;
  photo_url: string | null;
  previous_code: string | null;
  code_changed_by: string | null;
  code_changed_at: string | null;
  revoked_at: string | null;
}

function revokeErrorMessage(error: string | undefined) {
  switch (error) {
    case "INVALID_INPUT":
      return "The credential ID is invalid. Refresh the page and try again.";
    case "UNAUTHORIZED":
      return "You are not authorized to revoke this credential.";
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
      return "You are not authorized to change this code.";
    case "NOT_FOUND":
      return "The credential was not found. Refresh the page and try again.";
    case "CODE_ALREADY_IN_USE":
      return "That code is already assigned to another credential.";
    default:
      return "The credential code could not be changed. Please try again.";
  }
}

function StudentPicker({
  selectedStudentId,
  onSelect,
  inputId,
  disabled = false,
}: {
  selectedStudentId: string;
  onSelect: (studentId: string) => void;
  inputId: string;
  disabled?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [students, setStudents] = useState<StudentOption[]>([]);
  const [noMatchMessage, setNoMatchMessage] = useState("");
  const [searchError, setSearchError] = useState("");
  const [pending, startTransition] = useTransition();

  const search = () => {
    const normalizedQuery = query.trim();
    onSelect("");
    setStudents([]);
    setNoMatchMessage("");
    setSearchError("");
    if (!normalizedQuery) return;

    startTransition(async () => {
      try {
        const response = await searchStudentsForCredentials({ query: normalizedQuery });
        if (!response.success) {
          setSearchError("Students could not be searched. Please try again.");
          return;
        }
        const nextSearch = resolveCredentialStudentSearch(
          normalizedQuery,
          response.data as StudentOption[]
        );
        setStudents(nextSearch.students);
        setNoMatchMessage(nextSearch.noMatchMessage);
        onSelect(nextSearch.selectedStudentId);
      } catch {
        setSearchError("Students could not be searched. Please try again.");
      }
    });
  };

  return (
    <div className="grid min-w-0 gap-2">
      <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
        <Input
          id={inputId}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setStudents([]);
            setNoMatchMessage("");
            setSearchError("");
            onSelect("");
          }}
          placeholder="Search student"
          disabled={disabled || pending}
        />
        <Button
          className="w-full sm:w-auto"
          onClick={search}
          disabled={disabled || pending || !query.trim()}
          loading={pending}
        >
          Search students
        </Button>
      </div>
      {searchError && <p role="alert" className="text-sm">{searchError}</p>}
      {!pending && !searchError && noMatchMessage && (
        <p role="status" className="text-sm">{noMatchMessage}</p>
      )}
      {students.length > 0 && (
        <ul className="grid min-w-0 gap-2" aria-label="Student search matches">
          {students.map((student) => (
            <li key={student.id} className="min-w-0">
              <button
                type="button"
                aria-pressed={selectedStudentId === student.id}
                onClick={() => onSelect(student.id)}
                className={`grid w-full min-w-0 gap-1 rounded-ba-sm border p-3 text-left break-words ${
                  selectedStudentId === student.id
                    ? "border-ba-navy-800"
                    : "border-ba-border"
                }`}
              >
                <span className="font-medium">{student.name}</span>
                <span className="text-sm break-all">Student ID: {student.student_id}</span>
                <span className="text-sm break-all">{student.email}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function CertificateFileUploadControl({
  id,
  file,
  onFileChange,
  disabled = false,
}: {
  id: string;
  file: File | null;
  onFileChange: (file: File | null) => void;
  disabled?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <div
      className="flex h-10 min-w-0 items-center justify-between gap-2 rounded-ba-sm border border-ba-border px-3"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        const droppedFile = event.dataTransfer.files[0];
        if (droppedFile) onFileChange(droppedFile);
      }}
    >
      <span className="min-w-0 truncate text-sm">{file?.name ?? "No file selected"}</span>
      {file && (
        <Button
          variant="ghost"
          size="sm"
          disabled={disabled}
          onClick={() => {
            onFileChange(null);
            if (inputRef.current) inputRef.current.value = "";
          }}
        >
          Remove file
        </Button>
      )}
      <Button
        variant="secondary"
        size="sm"
        disabled={disabled}
        onClick={() => inputRef.current?.click()}
      >
        Choose file
      </Button>
      <input
        ref={inputRef}
        id={id}
        type="file"
        className="hidden"
        aria-label="Certificate file"
        accept="application/pdf,image/jpeg,image/png,image/webp"
        disabled={disabled}
        onChange={(event) => onFileChange(event.target.files?.[0] ?? null)}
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
}: {
  id: string;
  file: File | null;
  photoUrl: string | null;
  onFileChange: (file: File | null) => void;
  onRemoveCurrentPhoto?: () => void;
  disabled?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [previewUrl, setPreviewUrl] = useState("");

  useEffect(() => {
    if (file || !previewUrl) return;
    URL.revokeObjectURL(previewUrl);
  }, [file, previewUrl]);

  useEffect(() => {
    if (!previewUrl) return;
    return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const currentPreview = file ? previewUrl : photoUrl;
  const selectFile = (nextFile: File | null) => {
    setPreviewUrl(nextFile ? URL.createObjectURL(nextFile) : "");
    onFileChange(nextFile);
  };

  return (
    <div className="grid min-w-0 gap-2">
      <div
        className="flex h-10 min-w-0 items-center justify-between gap-2 rounded-ba-sm border border-ba-border px-3"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          const droppedFile = event.dataTransfer.files[0];
          if (droppedFile) selectFile(droppedFile);
        }}
      >
        <span className="min-w-0 truncate text-sm">
          {file?.name ?? (photoUrl ? "Current member photo" : "No photo selected")}
        </span>
        <Button
          variant="secondary"
          size="sm"
          disabled={disabled}
          onClick={() => inputRef.current?.click()}
        >
          Choose photo
        </Button>
        <input
          ref={inputRef}
          id={id}
          className="hidden"
          type="file"
          aria-label="Member photo"
          accept="image/jpeg,image/png,image/webp"
          disabled={disabled}
          onChange={(event) => selectFile(event.target.files?.[0] ?? null)}
        />
      </div>
      {currentPreview && (
        <div className="flex min-w-0 items-center gap-3">
          <Image
            src={currentPreview}
            alt="Member photo preview"
            width={48}
            height={48}
            unoptimized
            className="h-12 w-12 shrink-0 rounded-ba-sm border border-ba-border object-cover"
          />
          <Button
            variant="ghost"
            size="sm"
            disabled={disabled}
            onClick={() => {
              if (file) {
                selectFile(null);
                if (inputRef.current) inputRef.current.value = "";
              } else {
                onRemoveCurrentPhoto?.();
              }
            }}
          >
            Remove photo
          </Button>
        </div>
      )}
    </div>
  );
}

function CertificateRow({ certificate }: { certificate: CertificateOption }) {
  const router = useRouter();
  const [isRevoking, setIsRevoking] = useState(false);
  const [error, setError] = useState("");
  const [code, setCode] = useState(certificate.certificate_code);
  const [codeMessage, setCodeMessage] = useState("");
  const [isSavingCode, setIsSavingCode] = useState(false);

  const revoke = async () => {
    if (isRevoking || certificate.revoked_at) return;
    setIsRevoking(true);
    setError("");
    try {
      const result = await revokeCertificate({ certificateId: certificate.id });
      if (result.success) {
        router.refresh();
      } else {
        setError(revokeErrorMessage(result.error));
      }
    } catch (err) {
      console.error("CERTIFICATE_REVOKE_FAILED", err);
      setError("The certificate could not be revoked. Please try again.");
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
    <Card title={certificate.student_name} description={`${certificate.course_name || "Unlinked"} — ${certificate.certificate_code}`}>
      <div className="mt-2 grid gap-2">
        {certificate.holder_institution && <p className="text-sm">{certificate.holder_institution}</p>}
        {certificate.previous_code && (
          <p className="text-sm">
            Previous code: {certificate.previous_code}
            {certificate.code_changed_by ? ` · changed by ${certificate.code_changed_by}` : ""}
            {certificate.code_changed_at ? ` · ${new Date(certificate.code_changed_at).toLocaleString()}` : ""}
          </p>
        )}
        <p className="text-sm">
          {[certificate.trainer_name, certificate.hours ? `${certificate.hours} hours` : "", certificate.result, certificate.location, certificate.signature_name]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <div className="grid min-w-0 gap-2">
          <Input value={code} maxLength={64} onChange={(event) => setCode(event.target.value)} aria-label="Certificate code" />
          <Button fullWidth size="sm" disabled={isSavingCode || !code.trim()} loading={isSavingCode} onClick={() => { void updateCode(); }}>Change code</Button>
        </div>
        {codeMessage && <p role="alert" className="text-sm">{codeMessage}</p>}
      </div>
      {error && <p role="alert" className="mt-2 text-sm">{error}</p>}
      <div className="mt-3">
        <Button
          variant="danger"
          disabled={Boolean(certificate.revoked_at)}
          loading={isRevoking}
          onClick={() => { void revoke(); }}
        >
          {certificate.revoked_at ? "Revoked" : isRevoking ? "Revoking..." : "Revoke"}
        </Button>
      </div>
    </Card>
  );
}

function MembershipCardRow({ card }: { card: CardOption }) {
  const router = useRouter();
  const [isRevoking, setIsRevoking] = useState(false);
  const [error, setError] = useState("");
  const [code, setCode] = useState(card.card_code);
  const [codeMessage, setCodeMessage] = useState("");
  const [isSavingCode, setIsSavingCode] = useState(false);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoMessage, setPhotoMessage] = useState("");
  const [isSavingPhoto, setIsSavingPhoto] = useState(false);
  const [isRemovingPhoto, setIsRemovingPhoto] = useState(false);

  const revoke = async () => {
    if (isRevoking || card.revoked_at) return;
    setIsRevoking(true);
    setError("");
    try {
      const result = await revokeMembershipCard({ cardId: card.id });
      if (result.success) {
        router.refresh();
      } else {
        setError(revokeErrorMessage(result.error));
      }
    } catch (err) {
      console.error("MEMBERSHIP_CARD_REVOKE_FAILED", err);
      setError("The membership card could not be revoked. Please try again.");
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
    <Card title={card.student_name} description={`${card.card_code} — ${card.validity_end ? `Valid until ${card.validity_end}` : "No expiry"}`}>
      <div className="mt-2 grid gap-2">
        {card.holder_institution && <p className="text-sm">{card.holder_institution}</p>}
        {card.member_since && <p className="text-sm">Member since {card.member_since}</p>}
        {card.previous_code && (
          <p className="text-sm">
            Previous code: {card.previous_code}
            {card.code_changed_by ? ` · changed by ${card.code_changed_by}` : ""}
            {card.code_changed_at ? ` · ${new Date(card.code_changed_at).toLocaleString()}` : ""}
          </p>
        )}
        <div className="grid min-w-0 gap-2">
          <Input value={code} maxLength={64} onChange={(event) => setCode(event.target.value)} aria-label="Membership code" />
          <Button fullWidth size="sm" disabled={isSavingCode || !code.trim()} loading={isSavingCode} onClick={() => { void updateCode(); }}>Change code</Button>
        </div>
        {codeMessage && <p role="alert" className="text-sm">{codeMessage}</p>}
        <div className="grid gap-2">
          <PhotoUploadControl
            id={`card-photo-${card.id}`}
            file={photoFile}
            photoUrl={card.photo_url}
            onFileChange={setPhotoFile}
            onRemoveCurrentPhoto={() => { void removePhoto(); }}
            disabled={isSavingPhoto || isRemovingPhoto}
          />
          <Button fullWidth size="sm" disabled={isSavingPhoto || !photoFile} loading={isSavingPhoto} onClick={() => { void updatePhoto(); }}>Replace photo</Button>
        </div>
        {photoMessage && <p role="alert" className="text-sm">{photoMessage}</p>}
      </div>
      {error && <p role="alert" className="mt-2 text-sm">{error}</p>}
      <div className="mt-3">
        <Button
          variant="danger"
          disabled={Boolean(card.revoked_at)}
          loading={isRevoking}
          onClick={() => { void revoke(); }}
        >
          {card.revoked_at ? "Revoked" : isRevoking ? "Revoking..." : "Revoke"}
        </Button>
      </div>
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
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();

  const issue = () => startTransition(async () => {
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
    if (response.success) setCertificateFile(null);
    setMessage(response.success ? `Issued ${response.certificateCode ?? ""}` : issueErrorMessage(response.error));
  });

  return (
    <div>
      <PageHeader title="Certificates" description="Issue and revoke student certificates." />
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
                hint="Search by name, student ID, or email."
              >
                <StudentPicker
                  inputId="certificate-student-search"
                  selectedStudentId={studentId}
                  onSelect={setStudentId}
                  disabled={pending}
                />
              </FormField>
            </div>
          ) : (
            <div className="min-w-0">
              <FormField id="certificate-holder-name" label="Holder name">
                <Input id="certificate-holder-name" value={holderName} onChange={(event) => setHolderName(event.target.value)} maxLength={200} />
              </FormField>
            </div>
          )}
          <div className={holderType === "existing-student" ? "min-w-0 md:col-span-2" : "min-w-0"}>
            <FormField id="certificate-institution" label="Institution">
              <Input id="certificate-institution" value={holderInstitution} onChange={(event) => setHolderInstitution(event.target.value)} maxLength={200} />
            </FormField>
          </div>
          <div className="min-w-0 md:col-span-2">
            <FormField id="certificate-course-link" label="Course link">
              <Select id="certificate-course-link" value={linkType} onChange={(event) => setLinkType(event.target.value as "course" | "name" | "none")}>
                <option value="course">Choose an existing course</option>
                <option value="name">Enter a course name</option>
                <option value="none">Leave unlinked</option>
              </Select>
            </FormField>
          </div>
          {linkType === "course" && (
            <div className="min-w-0 md:col-span-2">
              <FormField id="certificate-course" label="Course">
                <Select id="certificate-course" value={courseId} onChange={(event) => setCourseId(event.target.value)}>
                  <option value="">Select a course</option>
                  {courses.map((course) => <option key={course.id} value={course.id}>{course.title}</option>)}
                </Select>
              </FormField>
            </div>
          )}
          {linkType === "name" && (
            <div className="min-w-0 md:col-span-2">
              <FormField id="certificate-course-name" label="Course or qualification name">
                <Input id="certificate-course-name" value={courseName} onChange={(event) => setCourseName(event.target.value)} maxLength={200} />
              </FormField>
            </div>
          )}
          <div className="min-w-0">
            <FormField id="certificate-trainer" label="Trainer name">
              <Input id="certificate-trainer" value={trainerName} onChange={(event) => setTrainerName(event.target.value)} maxLength={200} />
            </FormField>
          </div>
          <div className="min-w-0">
            <FormField id="certificate-hours" label="Hours">
              <Input id="certificate-hours" type="number" min="0.01" max="1000" step="0.01" value={hours} onChange={(event) => setHours(event.target.value)} />
            </FormField>
          </div>
          <div className="min-w-0">
            <FormField id="certificate-result" label="Result">
              <Input id="certificate-result" value={result} onChange={(event) => setResult(event.target.value)} maxLength={200} />
            </FormField>
          </div>
          <div className="min-w-0">
            <FormField id="certificate-location" label="Location">
              <Input id="certificate-location" value={location} onChange={(event) => setLocation(event.target.value)} maxLength={200} />
            </FormField>
          </div>
          <div className="min-w-0">
            <FormField id="certificate-signature" label="Signature name">
              <Input id="certificate-signature" value={signatureName} onChange={(event) => setSignatureName(event.target.value)} maxLength={200} />
            </FormField>
          </div>
          <div className="min-w-0 md:col-span-2">
            <FormField
              id="certificate-file"
              label="Certificate file"
              hint="Optional. PDF, JPG, PNG, or WebP, up to 4 MB. Drop a file here or choose one."
            >
              <CertificateFileUploadControl
                id="certificate-file"
                file={certificateFile}
                onFileChange={setCertificateFile}
                disabled={pending}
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
              <FormField id="certificate-custom-code" label="Custom certificate code">
                <Input id="certificate-custom-code" value={customCode} onChange={(event) => setCustomCode(event.target.value)} maxLength={64} />
              </FormField>
            </div>
          )}
          <div className="min-w-0 md:col-span-2">
            <Button fullWidth variant="primary" onClick={issue} disabled={pending || (holderType === "existing-student" ? !studentId : !holderName.trim()) || (linkType === "course" && !courseId) || (linkType === "name" && !courseName.trim()) || (codeMode === "custom" && !customCode.trim())}>Issue certificate</Button>
          </div>
        </div>
        {message && <p className="mt-3 text-sm">{message}</p>}
      </Card>
      <div className="mt-4 space-y-2">
        {certificates.map((certificate) => (
          <CertificateRow key={certificate.id} certificate={certificate} />
        ))}
      </div>
    </div>
  );
}

export function MembershipCardsAdmin({ cards }: { cards: CardOption[] }) {
  const [holderType, setHolderType] = useState<"existing-student" | "new-person">("existing-student");
  const [studentId, setStudentId] = useState("");
  const [holderName, setHolderName] = useState("");
  const [holderInstitution, setHolderInstitution] = useState("");
  const [validityEnd, setValidityEnd] = useState("");
  const [memberSince, setMemberSince] = useState("");
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [codeMode, setCodeMode] = useState<"generate" | "custom">("generate");
  const [customCode, setCustomCode] = useState("");
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();

  const issue = () => startTransition(async () => {
    const response = await issueMembershipCard({
      holderType,
      studentId: holderType === "existing-student" ? studentId : undefined,
      holderName: holderType === "new-person" ? holderName : undefined,
      holderInstitution: holderInstitution || null,
      validityEnd: validityEnd || null,
      memberSince: memberSince || null,
      photoFile,
      codeMode,
      customCode: codeMode === "custom" ? customCode : undefined,
    });
    if (response.success) setPhotoFile(null);
    setMessage(response.success ? `Issued ${response.cardCode ?? ""}` : issueErrorMessage(response.error));
  });

  return (
    <div>
      <PageHeader title="Membership Cards" description="Issue and revoke membership cards." />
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
              <FormField id="card-student-search" label="Student search" hint="Search by name, student ID, or email.">
                <StudentPicker
                  inputId="card-student-search"
                  selectedStudentId={studentId}
                  onSelect={setStudentId}
                  disabled={pending}
                />
              </FormField>
            </div>
          ) : (
            <div className="min-w-0">
              <FormField id="card-holder-name" label="Holder name">
                <Input id="card-holder-name" value={holderName} onChange={(event) => setHolderName(event.target.value)} maxLength={200} />
              </FormField>
            </div>
          )}
          <div className={holderType === "existing-student" ? "min-w-0 md:col-span-2" : "min-w-0"}>
            <FormField id="card-institution" label="Institution">
              <Input id="card-institution" value={holderInstitution} onChange={(event) => setHolderInstitution(event.target.value)} maxLength={200} />
            </FormField>
          </div>
          <div className="min-w-0">
            <FormField id="card-member-since" label="Member since">
              <Input id="card-member-since" type="date" value={memberSince} onChange={(event) => setMemberSince(event.target.value)} />
            </FormField>
          </div>
          <div className="min-w-0">
            <FormField id="card-expiry-date" label="Expiry date">
              <Input id="card-expiry-date" type="date" value={validityEnd} onChange={(event) => setValidityEnd(event.target.value)} />
            </FormField>
          </div>
          <div className="min-w-0 md:col-span-2">
            <FormField
              id="card-member-photo"
              label="Member photo"
              hint="Optional. JPG, PNG, or WebP, up to 4 MB. Drop a file here or choose one."
            >
              <PhotoUploadControl
                id="card-member-photo"
                file={photoFile}
                photoUrl={null}
                onFileChange={setPhotoFile}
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
              <FormField id="card-custom-code" label="Custom membership number">
                <Input id="card-custom-code" value={customCode} onChange={(event) => setCustomCode(event.target.value)} maxLength={64} />
              </FormField>
            </div>
          )}
          <div className="min-w-0 md:col-span-2">
            <Button fullWidth variant="primary" onClick={issue} disabled={pending || (holderType === "existing-student" ? !studentId : !holderName.trim()) || (codeMode === "custom" && !customCode.trim())}>Issue card</Button>
          </div>
        </div>
        {message && <p className="mt-3 text-sm">{message}</p>}
      </Card>
      <div className="mt-4 space-y-2">
        {cards.map((card) => (
          <MembershipCardRow key={card.id} card={card} />
        ))}
      </div>
    </div>
  );
}
