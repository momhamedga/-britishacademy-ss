"use server";

import { randomBytes } from "crypto";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { sql } from "@/lib/db";
import { isAdminAuthorized } from "@/lib/session";

const CourseLinkSchema = z.discriminatedUnion("linkType", [
  z.object({ linkType: z.literal("course"), courseId: z.string().uuid() }),
  z.object({ linkType: z.literal("name"), courseName: z.string().trim().min(1).max(200) }),
  z.object({ linkType: z.literal("none") }),
]);

const IssueCertificateSchema = z.object({
  studentId: z.string().uuid(),
  courseLink: CourseLinkSchema,
  certificateUrl: z.string().trim().url().nullable().optional(),
});

const CertificateIdSchema = z.object({ certificateId: z.string().uuid(), reason: z.string().trim().max(500).optional() });
const CardIdSchema = z.object({ cardId: z.string().uuid(), reason: z.string().trim().max(500).optional() });
const StudentSearchSchema = z.object({ query: z.string().trim().min(1).max(100) });
const IssueCardSchema = z.object({
  studentId: z.string().uuid(),
  validityEnd: z.string().date().nullable().optional(),
  cardUrl: z.string().trim().url().nullable().optional(),
});
const VerifyCodeSchema = z.object({ code: z.string().trim().min(1).max(128) });

function generateCode(prefix: "BA-CERT" | "BA-CARD"): string {
  return `${prefix}-${randomBytes(18).toString("base64url").toUpperCase()}`;
}

async function insertUniqueCertificate(values: {
  studentId: string;
  courseId: string | null;
  courseName: string | null;
  certificateUrl: string | null;
}) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = generateCode("BA-CERT");
    try {
      const rows = await sql`
        INSERT INTO public.certificates
          (student_id, course_id, course_name, certificate_code, certificate_url, issued_at)
        VALUES
          (${values.studentId}::uuid, ${values.courseId}::uuid, ${values.courseName},
           ${code}, ${values.certificateUrl}, NOW())
        ON CONFLICT (certificate_code) DO NOTHING
        RETURNING id::text AS id, certificate_code
      `;
      if (rows.length > 0) return rows[0];
    } catch (error) {
      throw error;
    }
  }
  throw new Error("CERTIFICATE_CODE_GENERATION_FAILED");
}

export async function issueCertificate(input: unknown) {
  if (!(await isAdminAuthorized())) return { success: false, error: "UNAUTHORIZED" };
  const parsed = IssueCertificateSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "INVALID_INPUT" };

  try {
    let courseId: string | null = null;
    let courseName: string | null = null;

    if (parsed.data.courseLink.linkType === "course") {
      courseId = parsed.data.courseLink.courseId;
      const courseRows = await sql`
        SELECT c.id::text AS id, c.title
        FROM public.courses c
        JOIN public.student_courses sc ON sc.course_id::text = c.id::text
        WHERE sc.student_id = ${parsed.data.studentId}::uuid
          AND c.id = ${courseId}::uuid
          AND COALESCE(sc.progress, 0) >= 100
        LIMIT 1
      `;
      if (courseRows.length === 0) return { success: false, error: "COURSE_NOT_COMPLETED" };
      courseName = courseRows[0].title as string;
    } else if (parsed.data.courseLink.linkType === "name") {
      courseName = parsed.data.courseLink.courseName;
    }

    const row = await insertUniqueCertificate({
      studentId: parsed.data.studentId,
      courseId,
      courseName,
      certificateUrl: parsed.data.certificateUrl ?? null,
    });
    revalidatePath("/admin/certificates");
    revalidatePath("/dashboard/certificates");
    return { success: true, certificateId: row.id, certificateCode: row.certificate_code };
  } catch (error) {
    console.error("CERTIFICATE_ISSUE_FAILED", error);
    return { success: false, error: "CERTIFICATE_ISSUE_FAILED" };
  }
}

export async function revokeCertificate(input: unknown) {
  if (!(await isAdminAuthorized())) return { success: false, error: "UNAUTHORIZED" };
  const parsed = CertificateIdSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "INVALID_INPUT" };

  try {
    await sql`
      UPDATE public.certificates
      SET revoked_at = COALESCE(revoked_at, NOW()),
          revoked_reason = ${parsed.data.reason ?? null},
          updated_at = NOW()
      WHERE id = ${parsed.data.certificateId}::uuid
    `;
    revalidatePath("/admin/certificates");
    revalidatePath("/certifications");
    revalidatePath("/dashboard/certificates");
    return { success: true };
  } catch (error) {
    console.error("CERTIFICATE_REVOKE_FAILED", error);
    return { success: false, error: "CERTIFICATE_REVOKE_FAILED" };
  }
}

export async function issueMembershipCard(input: unknown) {
  if (!(await isAdminAuthorized())) return { success: false, error: "UNAUTHORIZED" };
  const parsed = IssueCardSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "INVALID_INPUT" };

  try {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const code = generateCode("BA-CARD");
      const rows = await sql`
        INSERT INTO public.membership_cards
          (student_id, card_code, card_url, validity_end, issued_at)
        VALUES
          (${parsed.data.studentId}::uuid, ${code}, ${parsed.data.cardUrl ?? null},
           ${parsed.data.validityEnd ?? null}::date, NOW())
        ON CONFLICT (card_code) DO NOTHING
        RETURNING id::text AS id, card_code
      `;
      if (rows.length > 0) {
        revalidatePath("/admin/membership-cards");
        revalidatePath("/dashboard/MembershipCard");
        return { success: true, cardId: rows[0].id, cardCode: rows[0].card_code };
      }
    }
    return { success: false, error: "CARD_CODE_GENERATION_FAILED" };
  } catch (error) {
    console.error("MEMBERSHIP_CARD_ISSUE_FAILED", error);
    return { success: false, error: "MEMBERSHIP_CARD_ISSUE_FAILED" };
  }
}

export async function revokeMembershipCard(input: unknown) {
  if (!(await isAdminAuthorized())) return { success: false, error: "UNAUTHORIZED" };
  const parsed = CardIdSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "INVALID_INPUT" };

  try {
    await sql`
      UPDATE public.membership_cards
      SET revoked_at = COALESCE(revoked_at, NOW()),
          revoked_reason = ${parsed.data.reason ?? null},
          updated_at = NOW()
      WHERE id = ${parsed.data.cardId}::uuid
    `;
    revalidatePath("/admin/membership-cards");
    revalidatePath("/certifications");
    revalidatePath("/dashboard/MembershipCard");
    return { success: true };
  } catch (error) {
    console.error("MEMBERSHIP_CARD_REVOKE_FAILED", error);
    return { success: false, error: "MEMBERSHIP_CARD_REVOKE_FAILED" };
  }
}

export async function searchStudentsForCredentials(input: unknown) {
  if (!(await isAdminAuthorized())) return { success: false, data: [] };
  const parsed = StudentSearchSchema.safeParse(input);
  if (!parsed.success) return { success: false, data: [] };

  try {
    const query = parsed.data.query;
    const rows = await sql`
      SELECT id::text AS id, student_id, name, email
      FROM public.students
      WHERE student_id = ${query}
         OR name ILIKE ${`%${query}%`}
         OR email ILIKE ${`%${query}%`}
      ORDER BY name ASC
      LIMIT 20
    `;
    return { success: true, data: rows };
  } catch {
    return { success: false, data: [] };
  }
}

export async function getAdminCredentials() {
  if (!(await isAdminAuthorized())) return { success: false, certificates: [], cards: [] };
  try {
    const [certificates, cards] = await Promise.all([
      sql`
        SELECT cert.id::text AS id, cert.student_id::text AS student_id,
               s.name AS student_name, s.student_id AS student_number,
               cert.course_id::text AS course_id, cert.course_name,
               cert.certificate_code, cert.certificate_url, cert.issued_at,
               cert.revoked_at, cert.revoked_reason
        FROM public.certificates cert
        JOIN public.students s ON s.id = cert.student_id
        LEFT JOIN public.courses c ON c.id = cert.course_id
        ORDER BY cert.issued_at DESC
      `,
      sql`
        SELECT mc.id::text AS id, mc.student_id::text AS student_id,
               s.name AS student_name, s.student_id AS student_number,
               mc.card_code, mc.card_url, mc.validity_end, mc.issued_at,
               mc.revoked_at, mc.revoked_reason
        FROM public.membership_cards mc
        JOIN public.students s ON s.id = mc.student_id
        ORDER BY mc.issued_at DESC
      `,
    ]);
    return { success: true, certificates, cards };
  } catch (error) {
    console.error("ADMIN_CREDENTIALS_FETCH_FAILED", error);
    return { success: false, certificates: [], cards: [] };
  }
}

export async function verifyCredentialAction(input: unknown) {
  const parsed = VerifyCodeSchema.safeParse(input);
  if (!parsed.success) return { success: false, kind: "invalid", message: "Invalid Code" };

  try {
    const certRows = await sql`
      SELECT cert.certificate_code, cert.issued_at, cert.revoked_at,
             cert.course_name, c.title AS course_title, cert.certificate_url,
             s.name AS holder_name
      FROM public.certificates cert
      JOIN public.students s ON s.id = cert.student_id
      LEFT JOIN public.courses c ON c.id = cert.course_id
      WHERE cert.certificate_code = ${parsed.data.code}
      LIMIT 1
    `;
    if (certRows.length > 0) {
      const row = certRows[0];
      return {
        success: true,
        kind: "certificate",
        revoked: Boolean(row.revoked_at),
        holderName: row.holder_name,
        purpose: row.course_name || row.course_title || "Certificate",
        issuedAt: row.issued_at,
        validity: row.revoked_at ? "Revoked" : "Valid",
        code: row.certificate_code,
        assetUrl: row.certificate_url,
      };
    }

    const cardRows = await sql`
      SELECT mc.card_code, mc.issued_at, mc.validity_end, mc.revoked_at,
             mc.card_url, s.name AS holder_name
      FROM public.membership_cards mc
      JOIN public.students s ON s.id = mc.student_id
      WHERE mc.card_code = ${parsed.data.code}
      LIMIT 1
    `;
    if (cardRows.length === 0) return { success: false, kind: "invalid", message: "Invalid Code" };
    const row = cardRows[0];
    const expired = row.validity_end
      ? new Date(`${row.validity_end}T23:59:59Z`).getTime() < Date.now()
      : false;
    return {
      success: true,
      kind: "membership-card",
      revoked: Boolean(row.revoked_at),
      holderName: row.holder_name,
      purpose: "Membership Card",
      issuedAt: row.issued_at,
      validity: row.revoked_at ? "Revoked" : expired ? "Expired" : "Valid",
      code: row.card_code,
      assetUrl: row.card_url,
    };
  } catch (error) {
    console.error("CREDENTIAL_VERIFY_FAILED", error);
    return { success: false, kind: "invalid", message: "System Error" };
  }
}
