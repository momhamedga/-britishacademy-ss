"use server";

import { randomBytes } from "crypto";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { put } from "@vercel/blob";
import { sql } from "@/lib/db";
import { isAdminAuthorized } from "@/lib/session";
import { getClientIpFromHeaders, peekDatabaseRateLimit, recordDatabaseRateLimitFailure } from "@/lib/rate-limit";
import { headers } from "next/headers";
import {
  CertificateIssueSchema,
  CredentialCodeUpdateSchema,
  MembershipCardIssueSchema,
  MembershipPhotoUpdateSchema,
} from "@/lib/credential-schemas";
import { executeCredentialVerification, type CredentialVerificationRecord } from "@/lib/credential-verification";

const CertificateIdSchema = z.object({ certificateId: z.string().trim().min(1).max(64), reason: z.string().trim().max(500).optional() });
const CardIdSchema = z.object({ cardId: z.string().trim().min(1).max(64), reason: z.string().trim().max(500).optional() });
const StudentSearchSchema = z.object({ query: z.string().trim().min(1).max(100) });
const VerifyCodeSchema = z.object({ code: z.string().trim().min(1).max(128) });

function generateCode(prefix: "BA-CERT" | "BA-CARD"): string {
  return `${prefix}-${randomBytes(18).toString("base64url").toUpperCase()}`;
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "23505";
}

function isMissingColumn(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "42703";
}

async function credentialCodeExists(
  code: string,
  except?: { kind: "certificate" | "membership-card"; credentialId: string }
): Promise<boolean> {
  let rows;
  if (except?.kind === "certificate") {
    rows = await sql`
      SELECT 1 FROM public.certificates
      WHERE certificate_code = ${code} AND id::text <> ${except.credentialId}
      UNION ALL
      SELECT 1 FROM public.membership_cards WHERE card_code = ${code}
      LIMIT 1
    `;
  } else if (except?.kind === "membership-card") {
    rows = await sql`
      SELECT 1 FROM public.certificates WHERE certificate_code = ${code}
      UNION ALL
      SELECT 1 FROM public.membership_cards
      WHERE card_code = ${code} AND id::text <> ${except.credentialId}
      LIMIT 1
    `;
  } else {
    rows = await sql`
      SELECT 1 FROM public.certificates WHERE certificate_code = ${code}
      UNION ALL
      SELECT 1 FROM public.membership_cards WHERE card_code = ${code}
      LIMIT 1
    `;
  }
  return rows.length > 0;
}

async function insertCertificate(values: {
  studentId: string | null;
  courseId: string | null;
  courseName: string | null;
  certificateUrl: string | null;
  holderName: string | null;
  holderInstitution: string | null;
  trainerName: string | null;
  hours: number | null;
  result: string | null;
  location: string | null;
  signatureName: string | null;
  code: string;
}) {
  const rows = await sql`
    INSERT INTO public.certificates
      (student_id, course_id, course_name, certificate_code, certificate_url,
       holder_name, holder_institution, trainer_name, hours, result, location, signature_name, issued_at)
    VALUES
      (${values.studentId}::uuid, ${values.courseId}::uuid, ${values.courseName},
       ${values.code}, ${values.certificateUrl}, ${values.holderName}, ${values.holderInstitution},
       ${values.trainerName}, ${values.hours}, ${values.result}, ${values.location},
       ${values.signatureName}, NOW())
    ON CONFLICT (certificate_code) DO NOTHING
    RETURNING id::text AS id, certificate_code
  `;
  return (rows[0] as { id: string; certificate_code: string } | undefined) ?? null;
}

export async function issueCertificate(input: unknown) {
  if (!(await isAdminAuthorized())) return { success: false, error: "UNAUTHORIZED" };
  const parsed = CertificateIssueSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "INVALID_INPUT" };

  try {
    let courseId: string | null = null;
    let courseName: string | null = null;

    if (parsed.data.courseLink.linkType === "course") {
      courseId = parsed.data.courseLink.courseId;
      const courseRows = parsed.data.holderType === "existing-student"
        ? await sql`
            SELECT c.id::text AS id, c.title
            FROM public.courses c
            JOIN public.student_courses sc ON sc.course_id::text = c.id::text
            WHERE sc.student_id = ${parsed.data.studentId ?? null}::uuid
              AND c.id = ${courseId}::uuid
              AND COALESCE(sc.progress, 0) >= 100
            LIMIT 1
          `
        : await sql`
            SELECT id::text AS id, title
            FROM public.courses
            WHERE id = ${courseId}::uuid
            LIMIT 1
          `;
      if (courseRows.length === 0) {
        return {
          success: false,
          error: parsed.data.holderType === "existing-student" ? "COURSE_NOT_COMPLETED" : "COURSE_NOT_FOUND",
        };
      }
      courseName = courseRows[0].title as string;
    } else if (parsed.data.courseLink.linkType === "name") {
      courseName = parsed.data.courseLink.courseName;
    }

    const customCode = parsed.data.codeMode === "custom" ? parsed.data.customCode ?? null : null;
    if (customCode && await credentialCodeExists(customCode)) {
      return { success: false, error: "CODE_ALREADY_IN_USE" };
    }

    let row: { id: string; certificate_code: string } | null = null;
    for (let attempt = 0; attempt < (customCode ? 1 : 5); attempt += 1) {
      const code = customCode ?? generateCode("BA-CERT");
      if (!customCode && await credentialCodeExists(code)) continue;
      try {
        row = await insertCertificate({
          studentId: parsed.data.holderType === "existing-student" ? parsed.data.studentId ?? null : null,
          courseId,
          courseName,
          certificateUrl: parsed.data.certificateUrl ?? null,
          holderName: parsed.data.holderType === "new-person" ? parsed.data.holderName ?? null : null,
          holderInstitution: parsed.data.holderInstitution ?? null,
          trainerName: parsed.data.trainerName ?? null,
          hours: parsed.data.hours ?? null,
          result: parsed.data.result ?? null,
          location: parsed.data.location ?? null,
          signatureName: parsed.data.signatureName ?? null,
          code,
        });
      } catch (error) {
        if (customCode && isUniqueViolation(error)) return { success: false, error: "CODE_ALREADY_IN_USE" };
        if (isUniqueViolation(error)) continue;
        throw error;
      }
      if (row) break;
      if (customCode) return { success: false, error: "CODE_ALREADY_IN_USE" };
    }
    if (!row) return { success: false, error: "CERTIFICATE_CODE_GENERATION_FAILED" };

    revalidatePath("/admin/certificates");
    revalidatePath("/dashboard/certificates");
    revalidatePath("/certifications");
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
    const rows = await sql`
      UPDATE public.certificates
      SET revoked_at = COALESCE(revoked_at, NOW()),
          revoked_reason = ${parsed.data.reason ?? null},
          updated_at = NOW()
      WHERE id = ${parsed.data.certificateId}
      RETURNING id::text AS id
    `;
    if (rows.length === 0) return { success: false, error: "NOT_FOUND" };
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
  const parsed = MembershipCardIssueSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "INVALID_INPUT" };

  try {
    const customCode = parsed.data.codeMode === "custom" ? parsed.data.customCode ?? null : null;
    if (customCode && await credentialCodeExists(customCode)) {
      return { success: false, error: "CODE_ALREADY_IN_USE" };
    }

    await sql`
      SELECT holder_name, holder_institution, member_since, photo_url
      FROM public.membership_cards
      LIMIT 0
    `;
    const photo = await put(
      `membership-cards/${Date.now()}-${randomBytes(8).toString("hex")}`,
      parsed.data.photoFile,
      { access: "public" }
    );
    let created: { id: string; card_code: string } | null = null;
    for (let attempt = 0; attempt < (customCode ? 1 : 5); attempt += 1) {
      const code = customCode ?? generateCode("BA-CARD");
      if (!customCode && await credentialCodeExists(code)) continue;
      try {
        const rows = await sql`
          INSERT INTO public.membership_cards
            (student_id, holder_name, holder_institution, member_since,
             card_code, card_url, photo_url, validity_end, issued_at)
          VALUES
            (${parsed.data.holderType === "existing-student" ? parsed.data.studentId ?? null : null}::uuid,
             ${parsed.data.holderType === "new-person" ? parsed.data.holderName ?? null : null},
             ${parsed.data.holderInstitution ?? null}, ${parsed.data.memberSince ?? null}::date,
             ${code}, NULL, ${photo.url}, ${parsed.data.validityEnd ?? null}::date, NOW())
          ON CONFLICT (card_code) DO NOTHING
          RETURNING id::text AS id, card_code
        `;
        created = (rows[0] as { id: string; card_code: string } | undefined) ?? null;
      } catch (error) {
        if (customCode && isUniqueViolation(error)) return { success: false, error: "CODE_ALREADY_IN_USE" };
        if (isUniqueViolation(error)) continue;
        throw error;
      }
      if (created) break;
      if (customCode) return { success: false, error: "CODE_ALREADY_IN_USE" };
    }
    if (!created) return { success: false, error: "CARD_CODE_GENERATION_FAILED" };
    revalidatePath("/admin/membership-cards");
    revalidatePath("/dashboard/MembershipCard");
    revalidatePath("/certifications");
    return { success: true, cardId: created.id, cardCode: created.card_code };
  } catch (error) {
    console.error("MEMBERSHIP_CARD_ISSUE_FAILED", error);
    return { success: false, error: "MEMBERSHIP_CARD_ISSUE_FAILED" };
  }
}

export async function changeCredentialCode(input: unknown) {
  if (!(await isAdminAuthorized())) return { success: false, error: "UNAUTHORIZED" };
  const parsed = CredentialCodeUpdateSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "INVALID_INPUT" };

  try {
    const { kind, credentialId, code } = parsed.data;
    if (await credentialCodeExists(code, { kind, credentialId })) {
      return { success: false, error: "CODE_ALREADY_IN_USE" };
    }
    const rows = kind === "certificate"
      ? await sql`
          UPDATE public.certificates
          SET certificate_code = ${code}, updated_at = NOW()
          WHERE id::text = ${credentialId}
          RETURNING id::text AS id
        `
      : await sql`
          UPDATE public.membership_cards
          SET card_code = ${code}, updated_at = NOW()
          WHERE id::text = ${credentialId}
          RETURNING id::text AS id
        `;
    if (rows.length === 0) return { success: false, error: "NOT_FOUND" };
    revalidatePath(kind === "certificate" ? "/admin/certificates" : "/admin/membership-cards");
    revalidatePath("/certifications");
    revalidatePath(kind === "certificate" ? "/dashboard/certificates" : "/dashboard/MembershipCard");
    return { success: true, code };
  } catch (error) {
    if (isUniqueViolation(error)) return { success: false, error: "CODE_ALREADY_IN_USE" };
    console.error("CREDENTIAL_CODE_UPDATE_FAILED", error);
    return { success: false, error: "CREDENTIAL_CODE_UPDATE_FAILED" };
  }
}

export async function replaceMembershipCardPhoto(input: unknown) {
  if (!(await isAdminAuthorized())) return { success: false, error: "UNAUTHORIZED" };
  const parsed = MembershipPhotoUpdateSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "INVALID_INPUT" };

  try {
    const existing = await sql`
      SELECT photo_url FROM public.membership_cards
      WHERE id::text = ${parsed.data.cardId}
      LIMIT 1
    `;
    if (existing.length === 0) return { success: false, error: "NOT_FOUND" };
    const photo = await put(
      `membership-cards/${Date.now()}-${randomBytes(8).toString("hex")}`,
      parsed.data.photoFile,
      { access: "public" }
    );
    const rows = await sql`
      UPDATE public.membership_cards
      SET photo_url = ${photo.url}, updated_at = NOW()
      WHERE id::text = ${parsed.data.cardId}
      RETURNING id::text AS id
    `;
    if (rows.length === 0) return { success: false, error: "NOT_FOUND" };
    revalidatePath("/admin/membership-cards");
    revalidatePath("/certifications");
    revalidatePath("/dashboard/MembershipCard");
    return { success: true };
  } catch (error) {
    console.error("MEMBERSHIP_CARD_PHOTO_UPDATE_FAILED", error);
    return { success: false, error: "MEMBERSHIP_CARD_PHOTO_UPDATE_FAILED" };
  }
}

export async function revokeMembershipCard(input: unknown) {
  if (!(await isAdminAuthorized())) return { success: false, error: "UNAUTHORIZED" };
  const parsed = CardIdSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "INVALID_INPUT" };

  try {
    const rows = await sql`
      UPDATE public.membership_cards
      SET revoked_at = COALESCE(revoked_at, NOW()),
          revoked_reason = ${parsed.data.reason ?? null},
          updated_at = NOW()
      WHERE id = ${parsed.data.cardId}
      RETURNING id::text AS id
    `;
    if (rows.length === 0) return { success: false, error: "NOT_FOUND" };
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

export async function verifyCredentialAction(input: unknown) {
  const parsed = VerifyCodeSchema.safeParse(input);
  if (!parsed.success) return { success: false as const, kind: "invalid" as const, message: "Invalid Code" };

  try {
    const ip = getClientIpFromHeaders(await headers());
    return await executeCredentialVerification(parsed.data.code, {
      peekLimit: () => peekDatabaseRateLimit(
        `credential-verify:ip:${ip}`,
        10,
        15 * 60 * 1000
      ),
      recordFailure: () => recordDatabaseRateLimitFailure(
        `credential-verify:ip:${ip}`,
        10,
        15 * 60 * 1000
      ),
      findCertificate: async (code) => {
        let rows;
        try {
          rows = await sql`
            SELECT cert.certificate_code, cert.issued_at, cert.revoked_at,
                   cert.course_name, c.title AS course_title, cert.certificate_url,
                   COALESCE(s.name, cert.holder_name) AS holder_name,
                   cert.holder_institution, cert.trainer_name, cert.hours,
                   cert.result, cert.location, cert.signature_name
            FROM public.certificates cert
            LEFT JOIN public.students s ON s.id = cert.student_id
            LEFT JOIN public.courses c ON c.id = cert.course_id
            WHERE cert.certificate_code = ${code}
            LIMIT 1
          `;
        } catch (error) {
          if (!isMissingColumn(error)) throw error;
          rows = await sql`
            SELECT cert.certificate_code, cert.issued_at, cert.revoked_at,
                   cert.course_name, c.title AS course_title, cert.certificate_url,
                   s.name AS holder_name
            FROM public.certificates cert
            JOIN public.students s ON s.id = cert.student_id
            LEFT JOIN public.courses c ON c.id = cert.course_id
            WHERE cert.certificate_code = ${code}
            LIMIT 1
          `;
        }
        return (rows[0] as CredentialVerificationRecord | undefined) ?? null;
      },
      findMembershipCard: async (code) => {
        let rows;
        try {
          rows = await sql`
            SELECT mc.card_code, mc.issued_at, mc.validity_end, mc.member_since,
                   mc.revoked_at, mc.card_url, mc.photo_url,
                   COALESCE(s.name, mc.holder_name) AS holder_name, mc.holder_institution
            FROM public.membership_cards mc
            LEFT JOIN public.students s ON s.id = mc.student_id
            WHERE mc.card_code = ${code}
            LIMIT 1
          `;
        } catch (error) {
          if (!isMissingColumn(error)) throw error;
          rows = await sql`
            SELECT mc.card_code, mc.issued_at, mc.validity_end,
                   mc.revoked_at, mc.card_url, s.name AS holder_name
            FROM public.membership_cards mc
            JOIN public.students s ON s.id = mc.student_id
            WHERE mc.card_code = ${code}
            LIMIT 1
          `;
        }
        return (rows[0] as CredentialVerificationRecord | undefined) ?? null;
      },
    });
  } catch (error) {
    console.error("CREDENTIAL_VERIFY_FAILED", error);
    return { success: false as const, kind: "system-error" as const, message: "We're having a temporary problem on our side. Please try again." };
  }
}
