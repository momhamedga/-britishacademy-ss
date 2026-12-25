export interface CredentialStudentMatch {
  id: string;
  student_id: string;
  name: string;
  email: string;
}

export interface CredentialStudentSearchState {
  students: CredentialStudentMatch[];
  selectedStudentId: string;
  noMatchMessage: string;
}

export function clearCredentialStudentSearch(): CredentialStudentSearchState {
  return { students: [], selectedStudentId: "", noMatchMessage: "" };
}

export function resolveCredentialStudentSearch(
  query: string,
  students: CredentialStudentMatch[]
): CredentialStudentSearchState {
  return {
    students,
    selectedStudentId: students.length === 1 ? students[0].id : "",
    noMatchMessage: students.length === 0 ? `No student matches ${query}` : "",
  };
}

export function isCertificateIssueDisabled({
  pending,
  holderType,
  studentId,
  holderName,
  linkType,
  courseId,
  courseName,
  codeMode,
  customCode,
}: {
  pending: boolean;
  holderType: "existing-student" | "new-person";
  studentId: string;
  holderName: string;
  linkType: "course" | "name" | "none";
  courseId: string;
  courseName: string;
  codeMode: "generate" | "custom";
  customCode: string;
}): boolean {
  return pending
    || (holderType === "existing-student" ? !studentId : !holderName.trim())
    || (linkType === "course" && !courseId)
    || (linkType === "name" && !courseName.trim())
    || (codeMode === "custom" && !customCode.trim());
}
