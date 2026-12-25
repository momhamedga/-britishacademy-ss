"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  changeCredentialCode,
  issueCertificate,
  issueMembershipCard,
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
  disabled = false,
}: {
  selectedStudentId: string;
  onSelect: (studentId: string) => void;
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
      <Input
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setStudents([]);
          setNoMatchMessage("");
          setSearchError("");
          onSelect("");
        }}
        placeholder="Search student"
        aria-label="Search students by name, student ID, or email"
        disabled={disabled || pending}
      />
      <Button
        fullWidth
        onClick={search}
        disabled={disabled || pending || !query.trim()}
        loading={pending}
      >
        Search students
      </Button>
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
      setError("CERTIFICATE_REVOKE_FAILED");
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
      <Button
        variant="danger"
        disabled={Boolean(certificate.revoked_at)}
        loading={isRevoking}
        onClick={() => { void revoke(); }}
      >
        {certificate.revoked_at ? "Revoked" : isRevoking ? "Revoking..." : "Revoke"}
      </Button>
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
      setError("MEMBERSHIP_CARD_REVOKE_FAILED");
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

  return (
    <Card title={card.student_name} description={`${card.card_code} — ${card.validity_end ? `Valid until ${card.validity_end}` : "No expiry"}`}>
      <div className="mt-2 grid gap-2">
        {card.holder_institution && <p className="text-sm">{card.holder_institution}</p>}
        {card.member_since && <p className="text-sm">Member since {card.member_since}</p>}
        <div className="grid min-w-0 gap-2">
          <Input value={code} maxLength={64} onChange={(event) => setCode(event.target.value)} aria-label="Membership code" />
          <Button fullWidth size="sm" disabled={isSavingCode || !code.trim()} loading={isSavingCode} onClick={() => { void updateCode(); }}>Change code</Button>
        </div>
        {codeMessage && <p role="alert" className="text-sm">{codeMessage}</p>}
        <div className="grid gap-2">
          <Input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setPhotoFile(event.target.files?.[0] ?? null)} aria-label="Replace member photo" />
          <Button fullWidth size="sm" disabled={isSavingPhoto || !photoFile} loading={isSavingPhoto} onClick={() => { void updatePhoto(); }}>Replace photo</Button>
        </div>
        {photoMessage && <p role="alert" className="text-sm">{photoMessage}</p>}
      </div>
      {error && <p role="alert" className="mt-2 text-sm">{error}</p>}
      <Button
        variant="danger"
        disabled={Boolean(card.revoked_at)}
        loading={isRevoking}
        onClick={() => { void revoke(); }}
      >
        {card.revoked_at ? "Revoked" : isRevoking ? "Revoking..." : "Revoke"}
      </Button>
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
      codeMode,
      customCode: codeMode === "custom" ? customCode : undefined,
    });
    setMessage(response.success ? `Issued ${response.certificateCode ?? ""}` : issueErrorMessage(response.error));
  });

  return (
    <div>
      <PageHeader title="Certificates" description="Issue and revoke student certificates." />
      <Card title="Issue certificate">
        <div className="grid grid-cols-1 gap-3">
          <Select aria-label="Certificate holder type" value={holderType} onChange={(event) => {
            setStudentId("");
            setHolderType(event.target.value as "existing-student" | "new-person");
          }}>
            <option value="existing-student">Existing student</option>
            <option value="new-person">New person, no account</option>
          </Select>
          {holderType === "existing-student" ? (
            <StudentPicker selectedStudentId={studentId} onSelect={setStudentId} disabled={pending} />
          ) : (
            <Input value={holderName} onChange={(event) => setHolderName(event.target.value)} placeholder="Holder name" maxLength={200} />
          )}
          <Input value={holderInstitution} onChange={(event) => setHolderInstitution(event.target.value)} placeholder="Institution" maxLength={200} />
          <Select value={linkType} onChange={(event) => setLinkType(event.target.value as "course" | "name" | "none")}>
            <option value="course">Existing course</option>
            <option value="name">Free-text course name</option>
            <option value="none">Unlinked</option>
          </Select>
          {linkType === "course" && <Select value={courseId} onChange={(event) => setCourseId(event.target.value)}><option value="">Select course</option>{courses.map((course) => <option key={course.id} value={course.id}>{course.title}</option>)}</Select>}
          {linkType === "name" && <Input value={courseName} onChange={(event) => setCourseName(event.target.value)} placeholder="Course or qualification name" maxLength={200} />}
          <Input value={trainerName} onChange={(event) => setTrainerName(event.target.value)} placeholder="Trainer name" maxLength={200} />
          <Input type="number" min="0.01" step="0.01" value={hours} onChange={(event) => setHours(event.target.value)} placeholder="Hours" />
          <Input value={result} onChange={(event) => setResult(event.target.value)} placeholder="Result" maxLength={200} />
          <Input value={location} onChange={(event) => setLocation(event.target.value)} placeholder="Location" maxLength={200} />
          <Input value={signatureName} onChange={(event) => setSignatureName(event.target.value)} placeholder="Signature name" maxLength={200} />
          <Select value={codeMode} onChange={(event) => setCodeMode(event.target.value as "generate" | "custom")}>
            <option value="generate">Generate code automatically</option>
            <option value="custom">Enter code</option>
          </Select>
          {codeMode === "custom" && <Input value={customCode} onChange={(event) => setCustomCode(event.target.value)} placeholder="Certificate code" maxLength={64} />}
          <Button fullWidth variant="primary" onClick={issue} disabled={pending || (holderType === "existing-student" ? !studentId : !holderName.trim()) || (linkType === "course" && !courseId) || (linkType === "name" && !courseName.trim()) || (codeMode === "custom" && !customCode.trim())}>Issue certificate</Button>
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
    setMessage(response.success ? `Issued ${response.cardCode ?? ""}` : issueErrorMessage(response.error));
  });

  return (
    <div>
      <PageHeader title="Membership Cards" description="Issue and revoke membership cards." />
      <Card title="Issue membership card">
        <div className="grid grid-cols-1 gap-3">
          <Select aria-label="Membership card holder type" value={holderType} onChange={(event) => {
            setStudentId("");
            setHolderType(event.target.value as "existing-student" | "new-person");
          }}>
            <option value="existing-student">Existing student</option>
            <option value="new-person">New person, no account</option>
          </Select>
          {holderType === "existing-student" ? (
            <StudentPicker selectedStudentId={studentId} onSelect={setStudentId} disabled={pending} />
          ) : (
            <Input value={holderName} onChange={(event) => setHolderName(event.target.value)} placeholder="Holder name" maxLength={200} />
          )}
          <Input value={holderInstitution} onChange={(event) => setHolderInstitution(event.target.value)} placeholder="Institution" maxLength={200} />
          <Input type="date" value={memberSince} onChange={(event) => setMemberSince(event.target.value)} aria-label="Member since" />
          <Input type="date" value={validityEnd} onChange={(event) => setValidityEnd(event.target.value)} aria-label="Expiry date" />
          <Input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setPhotoFile(event.target.files?.[0] ?? null)} aria-label="Member photo" />
          <p className="text-sm">JPG, PNG, or WebP photo, up to 4 MB.</p>
          <Select value={codeMode} onChange={(event) => setCodeMode(event.target.value as "generate" | "custom")}>
            <option value="generate">Generate code automatically</option>
            <option value="custom">Enter code</option>
          </Select>
          {codeMode === "custom" && <Input value={customCode} onChange={(event) => setCustomCode(event.target.value)} placeholder="Membership code" maxLength={64} />}
          <Button fullWidth variant="primary" onClick={issue} disabled={pending || (holderType === "existing-student" ? !studentId : !holderName.trim()) || !photoFile || (codeMode === "custom" && !customCode.trim())}>Issue card</Button>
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
