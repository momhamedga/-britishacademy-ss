"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  issueCertificate,
  issueMembershipCard,
  revokeCertificate,
  revokeMembershipCard,
  searchStudentsForCredentials,
} from "@/actions/credential-actions";
import PageHeader from "./ui/PageHeader";
import Card from "./ui/Card";
import Button from "./ui/Button";
import Input from "./ui/Input";
import Select from "./ui/Select";

interface StudentOption { id: string; student_id: string; name: string; email: string }
interface CourseOption { id: string; title: string }

interface CertificateOption {
  id: string;
  student_name: string;
  course_name: string;
  certificate_code: string;
  revoked_at: string | null;
}

interface CardOption {
  id: string;
  student_name: string;
  card_code: string;
  validity_end: string | null;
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
    case "CERTIFICATE_REVOKE_FAILED":
      return "The certificate could not be revoked. Please try again.";
    case "MEMBERSHIP_CARD_REVOKE_FAILED":
      return "The membership card could not be revoked. Please try again.";
    default:
      return "The credential could not be revoked. Please try again.";
  }
}

function CertificateRow({ certificate }: { certificate: CertificateOption }) {
  const router = useRouter();
  const [isRevoking, setIsRevoking] = useState(false);
  const [error, setError] = useState("");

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

  return (
    <Card title={certificate.student_name} description={`${certificate.course_name || "Unlinked"} — ${certificate.certificate_code}`}>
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

  return (
    <Card title={card.student_name} description={`${card.card_code} — ${card.validity_end ? `Valid until ${card.validity_end}` : "No expiry"}`}>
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
  const [studentQuery, setStudentQuery] = useState("");
  const [students, setStudents] = useState<StudentOption[]>([]);
  const [studentId, setStudentId] = useState("");
  const [linkType, setLinkType] = useState<"course" | "name" | "none">("course");
  const [courseId, setCourseId] = useState("");
  const [courseName, setCourseName] = useState("");
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();

  const search = () => startTransition(async () => {
    const result = await searchStudentsForCredentials({ query: studentQuery });
    setStudents(result.success ? result.data as StudentOption[] : []);
  });

  const issue = () => startTransition(async () => {
    const courseLink = linkType === "course"
      ? { linkType: "course" as const, courseId }
      : linkType === "name"
        ? { linkType: "name" as const, courseName }
        : { linkType: "none" as const };
    const result = await issueCertificate({ studentId, courseLink });
    setMessage(result.success ? `Issued ${result.certificateCode ?? ""}` : (result.error ?? "FAILED"));
  });

  return (
    <div>
      <PageHeader title="Certificates" description="Issue and revoke student certificates." />
      <Card title="Issue certificate">
        <div className="grid gap-3 md:grid-cols-2">
          <Input value={studentQuery} onChange={(event) => setStudentQuery(event.target.value)} placeholder="Search student" />
          <Button onClick={search} disabled={pending || !studentQuery}>Search</Button>
          <Select value={studentId} onChange={(event) => setStudentId(event.target.value)}>
            <option value="">Select student</option>
            {students.map((student) => <option key={student.id} value={student.id}>{student.name} ({student.student_id})</option>)}
          </Select>
          <Select value={linkType} onChange={(event) => setLinkType(event.target.value as "course" | "name" | "none")}>
            <option value="course">Existing course</option>
            <option value="name">Free-text course name</option>
            <option value="none">Unlinked</option>
          </Select>
          {linkType === "course" && <Select value={courseId} onChange={(event) => setCourseId(event.target.value)}><option value="">Select course</option>{courses.map((course) => <option key={course.id} value={course.id}>{course.title}</option>)}</Select>}
          {linkType === "name" && <Input value={courseName} onChange={(event) => setCourseName(event.target.value)} placeholder="Course name" />}
          <Button variant="primary" onClick={issue} disabled={pending || !studentId || (linkType === "course" && !courseId) || (linkType === "name" && !courseName)}>Issue certificate</Button>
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
  const [query, setQuery] = useState("");
  const [students, setStudents] = useState<StudentOption[]>([]);
  const [studentId, setStudentId] = useState("");
  const [validityEnd, setValidityEnd] = useState("");
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();

  const search = () => startTransition(async () => {
    const result = await searchStudentsForCredentials({ query });
    setStudents(result.success ? result.data as StudentOption[] : []);
  });

  const issue = () => startTransition(async () => {
    const result = await issueMembershipCard({ studentId, validityEnd: validityEnd || null });
    setMessage(result.success ? `Issued ${result.cardCode ?? ""}` : (result.error ?? "FAILED"));
  });

  return (
    <div>
      <PageHeader title="Membership Cards" description="Issue and revoke membership cards." />
      <Card title="Issue membership card">
        <div className="grid gap-3 md:grid-cols-2">
          <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search student" />
          <Button onClick={search} disabled={pending || !query}>Search</Button>
          <Select value={studentId} onChange={(event) => setStudentId(event.target.value)}><option value="">Select student</option>{students.map((student) => <option key={student.id} value={student.id}>{student.name} ({student.student_id})</option>)}</Select>
          <Input type="date" value={validityEnd} onChange={(event) => setValidityEnd(event.target.value)} />
          <Button variant="primary" onClick={issue} disabled={pending || !studentId}>Issue card</Button>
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
