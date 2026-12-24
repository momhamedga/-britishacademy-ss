"use server"

import { getCurrentStudentId } from "@/lib/session";
import { buildStudentCertificatesQuery } from "@/lib/student-queries";
import type { StudentCertificate } from "@/types";
import { executeGetStudentCredential, StudentCredentialSchema } from "@/lib/student-credentials";

export async function getStudentCertificates() {
  try {
    const studentId = await getCurrentStudentId();
    if (!studentId) return { success: false, data: [] };

    const { sql } = await import("@/lib/db");

    const query = buildStudentCertificatesQuery(studentId);
    const data = await sql.query(query.text, query.params);

    return { success: true, data: (data || []) as unknown as StudentCertificate[] };
  } catch (error) {
    console.error("STUDENT_CERTIFICATES_LOAD_FAILED", error);
    return { success: false, data: [] };
}
}

export async function getStudentCredentials() {
    const studentId = await getCurrentStudentId();
    if (!studentId) return { success: false, certificates: [], card: null };
    try {
      const { sql } = await import("@/lib/db");
      const [certificates, cards] = await Promise.all([
        sql`
          SELECT cert.id::text AS id,
                 COALESCE(cert.course_name, c.title, 'Certificate') AS title,
                 cert.certificate_code, cert.certificate_url,
                 COALESCE(cert.certificate_url, c.certificate_template_url) AS asset_url,
                 cert.issued_at, cert.revoked_at
          FROM public.certificates cert
          LEFT JOIN public.courses c ON c.id = cert.course_id
          WHERE cert.student_id = ${studentId}::uuid
          ORDER BY cert.issued_at DESC
        `,
        sql`
          SELECT id::text AS id, card_code, card_url, validity_end,
                 issued_at, revoked_at
          FROM public.membership_cards
          WHERE student_id = ${studentId}::uuid
          ORDER BY issued_at DESC
          LIMIT 1
        `,
      ]);
      return { success: true, certificates, card: cards[0] ?? null };
    } catch (error) {
      console.error("STUDENT_CREDENTIALS_FETCH_FAILED", error);
      return { success: false, certificates: [], card: null };
    }
}

export async function getStudentCredentialById(input: unknown) {
    const parsed = StudentCredentialSchema.safeParse(input);
    if (!parsed.success) return { success: false, error: "INVALID_INPUT" };

    return executeGetStudentCredential(
      parsed.data.kind,
      parsed.data.id,
      getCurrentStudentId,
      async (studentId, kind, id) => {
        const { sql } = await import("@/lib/db");
        if (kind === "certificate") {
          const rows = await sql`
            SELECT cert.id::text AS id, cert.certificate_code,
                   COALESCE(cert.course_name, c.title, 'Certificate') AS title,
                   cert.certificate_url, cert.issued_at, cert.revoked_at
            FROM public.certificates cert
            LEFT JOIN public.courses c ON c.id = cert.course_id
            WHERE cert.id = ${id}::uuid AND cert.student_id = ${studentId}::uuid
            LIMIT 1
          `;
          return rows[0] ?? null;
}
        const rows = await sql`
          SELECT id::text AS id, card_code, card_url, validity_end, issued_at, revoked_at
          FROM public.membership_cards
          WHERE id = ${id}::uuid AND student_id = ${studentId}::uuid
          LIMIT 1
        `;
        return rows[0] ?? null;
      }
    );
  }
