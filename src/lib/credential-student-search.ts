export interface CredentialStudentMatch {
  id: string;
  student_id: string;
  name: string;
  email: string;
}

export function resolveCredentialStudentSearch(
  query: string,
  students: CredentialStudentMatch[]
) {
  return {
    students,
    selectedStudentId: students.length === 1 ? students[0].id : "",
    noMatchMessage: students.length === 0 ? `No student matches ${query}` : "",
  };
}
