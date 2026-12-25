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
        COALESCE(cert.course_name, c.title, 'Certificate') as title,
        COALESCE(c.category, 'Professional') as category,
        cert.certificate_code,
        CASE WHEN cert.revoked_at IS NULL
          THEN COALESCE(cert.certificate_url, c.certificate_template_url)
          ELSE NULL
        END as certificate_url,
        cert.issued_at, cert.revoked_at
      FROM public.certificates cert
      LEFT JOIN public.courses c ON cert.course_id::text = c.id::text
      WHERE cert.student_id = $1::uuid
      ORDER BY cert.issued_at DESC
    `,
    params: [studentId],
  };
}

export function buildStudentMembershipCardQuery(studentId: string): StudentSqlQuery {
  return {
    text: `
      SELECT card_code, card_url, photo_url, holder_institution,
             member_since, validity_end, issued_at, revoked_at
      FROM public.membership_cards
      WHERE student_id = $1::uuid
      ORDER BY issued_at DESC
      LIMIT 1
    `,
    params: [studentId],
  };
}
