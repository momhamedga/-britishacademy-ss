export interface StudentSqlQuery {
  text: string;
  params: [string];
}

export function buildStudentProfileQuery(studentId: string): StudentSqlQuery {
  return {
    text: `
      SELECT id, student_id, name, email, rank, membership_card_url, created_at
      FROM public.students
      WHERE id = $1::uuid
      LIMIT 1
    `,
    params: [studentId],
  };
}

export function buildStudentCertificatesQuery(studentId: string): StudentSqlQuery {
  return {
    text: `
      SELECT
        c.title, c.category, cert.certificate_code,
        COALESCE(cert.certificate_url, c.certificate_template_url) as certificate_url, cert.issued_at
      FROM public.certificates cert
      JOIN public.courses c ON cert.course_id::text = c.id::text
      WHERE cert.student_id = $1::uuid
      ORDER BY cert.issued_at DESC
    `,
    params: [studentId],
  };
}
