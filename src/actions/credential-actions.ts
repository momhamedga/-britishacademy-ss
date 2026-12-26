"use server";

import { randomBytes } from "crypto";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { del, put } from "@vercel/blob";
import { sql } from "@/lib/db";
import { isAdminAuthorized } from "@/lib/session";
import { getClientIpFromHeaders, peekDatabaseRateLimit, recordDatabaseRateLimitFailure } from "@/lib/rate-limit";
import { getPrivateBlobToken, isPrivateVercelBlobUrl } from "@/lib/private-blob";
import { headers } from "next/headers";
import {
  CertificateEditSchema,
  CertificateIssueSchema,
  CredentialCodeUpdateSchema,
  MembershipCardEditSchema,
  MembershipCardIssueSchema,
  MembershipPhotoRemoveSchema,
  MembershipPhotoUpdateSchema,
} from "@/lib/credential-schemas";
import { executeCredentialVerification, type CredentialVerificationRecord } from "@/lib/credential-verification";
import {
  classifyCredentialDbError,
  executeCredentialCodeChange,
  insertForCredentialHolder,
  insertWithOptionalUpload,
  issueCredentialWithCode,
  replaceStoredPhoto,
} from "@/lib/credential-workflows";

const CertificateIdSchema = z.object({ certificateId: z.string().trim().min(1).max(64), reason: z.string().trim().max(500).optional() });
const CardIdSchema = z.object({ cardId: z.string().trim().min(1).max(64), reason: z.string().trim().max(500).optional() });
const StudentSearchSchema = z.object({ query: z.string().trim().min(2).max(64) });
const MAX_CONCURRENT_STUDENT_SEARCHES = 10;
let activeStudentSearches = 0;
const VerifyCodeSchema = z.object({ code: z.string().trim().min(1).max(128) });

function generateCode(prefix: "BA-CERT" | "BA-CARD"): string {
  return `${prefix}-${randomBytes(18).toString("base64url").toUpperCase()}`;
}

function isMissingColumn(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "42703";
}

async function deleteBlobSafely(url: string, logLabel: string): Promise<void> {
  try {
    const refs = await sql`
      SELECT 1 FROM public.certificates WHERE certificate_url = ${url}
      UNION ALL
      SELECT 1 FROM public.membership_cards WHERE photo_url = ${url} OR card_url = ${url}
      UNION ALL
      SELECT 1 FROM public.courses WHERE certificate_template_url = ${url} OR image_url = ${url}
      UNION ALL
      SELECT 1 FROM public.students WHERE photo_url = ${url}
      LIMIT 1
    `;
    if (refs.length > 0) return;
    const token = isPrivateVercelBlobUrl(url) ? getPrivateBlobToken() : process.env.BLOB_READ_WRITE_TOKEN;
    await del(url, token ? { token } : undefined);
  } catch (error) {
    console.error(logLabel, error);
  }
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
    const issued = await insertWithOptionalUpload(parsed.data.certificateFile, {
      upload: async (file) => {
        const blob = await put(
          `certificates/${Date.now()}-${randomBytes(8).toString("hex")}`,
          file,
          { access: "private", contentType: file.type, ...(getPrivateBlobToken() ? { token: getPrivateBlobToken() } : {}) }
        );
        return blob.url;
      },
      persist: async (certificateUrl) => issueCredentialWithCode({
        customCode,
        generateCode: () => generateCode("BA-CERT"),
        codeExists: credentialCodeExists,
        insert: (code) => insertForCredentialHolder(parsed.data, (holder) => insertCertificate({
          ...holder,
          courseId,
          courseName,
          certificateUrl: certificateUrl ?? parsed.data.certificateUrl ?? null,
          holderInstitution: parsed.data.holderInstitution ?? null,
          trainerName: parsed.data.trainerName ?? null,
          hours: parsed.data.hours ?? null,
          result: parsed.data.result ?? null,
          location: parsed.data.location ?? null,
          signatureName: parsed.data.signatureName ?? null,
          code,
        })),
      }),
      remove: (url) => deleteBlobSafely(url, "CERTIFICATE_FILE_CLEANUP_FAILED"),
    });
    if (!issued.success) {
      return {
        success: false,
        error: issued.error === "CODE_GENERATION_FAILED"
          ? "CERTIFICATE_CODE_GENERATION_FAILED"
          : issued.error === "UPLOAD_FAILED"
            ? "CERTIFICATE_UPLOAD_FAILED"
            : issued.error,
      };
    }

    revalidatePath("/admin/certificates");
    revalidatePath("/dashboard/certificates");
    revalidatePath("/certifications");
    return { success: true, certificateId: issued.record.id, certificateCode: issued.record.certificate_code };
  } catch (error) {
    console.error("CERTIFICATE_ISSUE_FAILED", error);
    return { success: false, error: classifyCredentialDbError(error, "CERTIFICATE_ISSUE_FAILED") };
  }
}

export async function updateCertificate(input: unknown) {
  if (!(await isAdminAuthorized())) return { success: false, error: "UNAUTHORIZED" };
  const parsed = CertificateEditSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "INVALID_INPUT" };

  let uploadedUrl: string | null = null;
  try {
    const existingRows = await sql`
      SELECT id::text AS id, student_id::text AS student_id, holder_name, course_name,
             holder_institution, trainer_name, hours, result, location, signature_name,
             certificate_url, edit_history, revoked_at
      FROM public.certificates
      WHERE id::text = ${parsed.data.certificateId}
      LIMIT 1
    `;
    const existing = existingRows[0] as Record<string, unknown> | undefined;
    if (!existing) return { success: false, error: "NOT_FOUND" };
    if (existing.revoked_at) return { success: false, error: "CREDENTIAL_REVOKED" };

    if (parsed.data.certificateFile) {
      try {
        const blob = await put(
          `certificates/${Date.now()}-${randomBytes(8).toString("hex")}`,
          parsed.data.certificateFile,
          { access: "private", contentType: parsed.data.certificateFile.type, ...(getPrivateBlobToken() ? { token: getPrivateBlobToken() } : {}) }
        );
        uploadedUrl = blob.url;
      } catch (uploadError) {
        console.error("CERTIFICATE_UPLOAD_FAILED", uploadError);
        return { success: false, error: "CERTIFICATE_UPLOAD_FAILED" };
      }
    }

    const isStandalone = !existing.student_id;
    const nextHolderName = isStandalone
      ? (parsed.data.holderName !== undefined ? (parsed.data.holderName?.trim() || null) : (existing.holder_name as string | null))
      : null;
    if (isStandalone && !nextHolderName) {
      if (uploadedUrl) await deleteBlobSafely(uploadedUrl, "CERTIFICATE_FILE_CLEANUP_FAILED");
      return { success: false, error: "INVALID_INPUT" };
    }

    const nextCourseName = parsed.data.courseName !== undefined
      ? (parsed.data.courseName?.trim() || null)
      : (existing.course_name as string | null);
    const nextInstitution = parsed.data.holderInstitution !== undefined
      ? (parsed.data.holderInstitution?.trim() || null)
      : (existing.holder_institution as string | null);
    const nextTrainer = parsed.data.trainerName !== undefined
      ? (parsed.data.trainerName?.trim() || null)
      : (existing.trainer_name as string | null);
    const nextHours = parsed.data.hours !== undefined
      ? parsed.data.hours
      : (existing.hours !== null && existing.hours !== undefined ? Number(existing.hours) : null);
    const nextResult = parsed.data.result !== undefined
      ? (parsed.data.result?.trim() || null)
      : (existing.result as string | null);
    const nextLocation = parsed.data.location !== undefined
      ? (parsed.data.location?.trim() || null)
      : (existing.location as string | null);
    const nextSignature = parsed.data.signatureName !== undefined
      ? (parsed.data.signatureName?.trim() || null)
      : (existing.signature_name as string | null);
    const nextCertificateUrl = uploadedUrl ?? (existing.certificate_url as string | null);

    const changes: Record<string, { from: unknown; to: unknown }> = {};
    const recordChange = (field: string, before: unknown, after: unknown) => {
      if ((before ?? null) !== (after ?? null)) {
        changes[field] = { from: before ?? null, to: after ?? null };
      }
    };
    if (isStandalone) recordChange("holderName", existing.holder_name, nextHolderName);
    recordChange("courseName", existing.course_name, nextCourseName);
    recordChange("holderInstitution", existing.holder_institution, nextInstitution);
    recordChange("trainerName", existing.trainer_name, nextTrainer);
    recordChange("hours", existing.hours !== null && existing.hours !== undefined ? Number(existing.hours) : null, nextHours);
    recordChange("result", existing.result, nextResult);
    recordChange("location", existing.location, nextLocation);
    recordChange("signatureName", existing.signature_name, nextSignature);
    if (uploadedUrl) recordChange("certificateFile", existing.certificate_url, uploadedUrl);

    if (Object.keys(changes).length === 0) {
      return { success: true };
    }

    const priorHistory = Array.isArray(existing.edit_history) ? existing.edit_history : [];
    const nextHistory = [
      ...priorHistory,
      { changedByRole: "admin", changedAt: new Date().toISOString(), changes },
    ].slice(-20);

    const updated = await sql`
      UPDATE public.certificates
      SET holder_name = ${isStandalone ? nextHolderName : null},
          course_name = ${nextCourseName},
          holder_institution = ${nextInstitution},
          trainer_name = ${nextTrainer},
          hours = ${nextHours},
          result = ${nextResult},
          location = ${nextLocation},
          signature_name = ${nextSignature},
          certificate_url = ${nextCertificateUrl},
          edit_history = ${JSON.stringify(nextHistory)}::jsonb,
          updated_at = NOW()
      WHERE id::text = ${parsed.data.certificateId}
      RETURNING id::text AS id
    `;
    if (updated.length === 0) {
      if (uploadedUrl) await deleteBlobSafely(uploadedUrl, "CERTIFICATE_FILE_CLEANUP_FAILED");
      return { success: false, error: "NOT_FOUND" };
    }

    if (uploadedUrl && existing.certificate_url && existing.certificate_url !== uploadedUrl) {
      await deleteBlobSafely(String(existing.certificate_url), "CERTIFICATE_FILE_CLEANUP_FAILED");
    }

    revalidatePath("/admin/certificates");
    revalidatePath("/dashboard/certificates");
    revalidatePath("/certifications");
    return {
      success: true,
      updated: {
        student_name: isStandalone ? nextHolderName : undefined,
        course_name: nextCourseName ?? "Unlinked",
        holder_institution: nextInstitution,
        trainer_name: nextTrainer,
        hours: nextHours,
        result: nextResult,
        location: nextLocation,
        signature_name: nextSignature,
        certificate_url: nextCertificateUrl,
        edit_history: nextHistory,
      },
    };
  } catch (error) {
    if (uploadedUrl) await deleteBlobSafely(uploadedUrl, "CERTIFICATE_FILE_CLEANUP_FAILED");
    console.error("CERTIFICATE_UPDATE_FAILED", error);
    return { success: false, error: classifyCredentialDbError(error, "CERTIFICATE_UPDATE_FAILED") };
  }
}

export async function updateMembershipCard(input: unknown) {
  if (!(await isAdminAuthorized())) return { success: false, error: "UNAUTHORIZED" };
  const parsed = MembershipCardEditSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "INVALID_INPUT" };

  let uploadedUrl: string | null = null;
  try {
    const existingRows = await sql`
      SELECT id::text AS id, student_id::text AS student_id, holder_name,
             holder_institution, programme, member_since::text AS member_since,
             validity_end::text AS validity_end, photo_url, edit_history, revoked_at
      FROM public.membership_cards
      WHERE id::text = ${parsed.data.cardId}
      LIMIT 1
    `;
    const existing = existingRows[0] as Record<string, unknown> | undefined;
    if (!existing) return { success: false, error: "NOT_FOUND" };
    if (existing.revoked_at) return { success: false, error: "CREDENTIAL_REVOKED" };

    if (parsed.data.photoFile) {
      try {
        const photo = await put(
          `membership-cards/${Date.now()}-${randomBytes(8).toString("hex")}`,
          parsed.data.photoFile,
          { access: "private", contentType: parsed.data.photoFile.type, ...(getPrivateBlobToken() ? { token: getPrivateBlobToken() } : {}) }
        );
        uploadedUrl = photo.url;
      } catch (uploadError) {
        console.error("CARD_PHOTO_UPLOAD_FAILED", uploadError);
        return { success: false, error: "CARD_PHOTO_UPLOAD_FAILED" };
      }
    }

    const isStandalone = !existing.student_id;
    const nextHolderName = isStandalone
      ? (parsed.data.holderName !== undefined ? (parsed.data.holderName?.trim() || null) : (existing.holder_name as string | null))
      : null;
    if (isStandalone && !nextHolderName) {
      if (uploadedUrl) await deleteBlobSafely(uploadedUrl, "MEMBERSHIP_CARD_PHOTO_CLEANUP_FAILED");
      return { success: false, error: "INVALID_INPUT" };
    }

    const nextInstitution = parsed.data.holderInstitution !== undefined
      ? (parsed.data.holderInstitution?.trim() || null)
      : (existing.holder_institution as string | null);
    const nextProgramme = parsed.data.programme !== undefined
      ? (parsed.data.programme?.trim() || null)
      : (existing.programme as string | null);
    const nextMemberSince = parsed.data.memberSince !== undefined
      ? parsed.data.memberSince
      : (existing.member_since as string | null);
    const nextValidityEnd = parsed.data.validityEnd !== undefined
      ? parsed.data.validityEnd
      : (existing.validity_end as string | null);
    const nextPhotoUrl = uploadedUrl ?? (existing.photo_url as string | null);

    const changes: Record<string, { from: unknown; to: unknown }> = {};
    const recordChange = (field: string, before: unknown, after: unknown) => {
      if ((before ?? null) !== (after ?? null)) {
        changes[field] = { from: before ?? null, to: after ?? null };
      }
    };
    if (isStandalone) recordChange("holderName", existing.holder_name, nextHolderName);
    recordChange("holderInstitution", existing.holder_institution, nextInstitution);
    recordChange("programme", existing.programme, nextProgramme);
    recordChange("memberSince", existing.member_since ? String(existing.member_since).slice(0, 10) : null, nextMemberSince);
    recordChange("validityEnd", existing.validity_end ? String(existing.validity_end).slice(0, 10) : null, nextValidityEnd);
    if (uploadedUrl) recordChange("photoFile", existing.photo_url, uploadedUrl);

    if (Object.keys(changes).length === 0) {
      return { success: true };
    }

    const priorHistory = Array.isArray(existing.edit_history) ? existing.edit_history : [];
    const nextHistory = [
      ...priorHistory,
      { changedByRole: "admin", changedAt: new Date().toISOString(), changes },
    ].slice(-20);

    const updated = await sql`
      UPDATE public.membership_cards
      SET holder_name = ${isStandalone ? nextHolderName : null},
          holder_institution = ${nextInstitution},
          programme = ${nextProgramme},
          member_since = ${nextMemberSince}::date,
          validity_end = ${nextValidityEnd}::date,
          photo_url = ${nextPhotoUrl},
          edit_history = ${JSON.stringify(nextHistory)}::jsonb,
          updated_at = NOW()
      WHERE id::text = ${parsed.data.cardId}
      RETURNING id::text AS id
    `;
    if (updated.length === 0) {
      if (uploadedUrl) await deleteBlobSafely(uploadedUrl, "MEMBERSHIP_CARD_PHOTO_CLEANUP_FAILED");
      return { success: false, error: "NOT_FOUND" };
    }

    if (uploadedUrl && existing.photo_url && existing.photo_url !== uploadedUrl) {
      await deleteBlobSafely(String(existing.photo_url), "MEMBERSHIP_CARD_PHOTO_CLEANUP_FAILED");
    }

    revalidatePath("/admin/membership-cards");
    revalidatePath("/dashboard/MembershipCard");
    revalidatePath("/certifications");
    return {
      success: true,
      updated: {
        student_name: isStandalone ? nextHolderName : undefined,
        holder_institution: nextInstitution,
        programme: nextProgramme,
        member_since: nextMemberSince,
        validity_end: nextValidityEnd,
        photo_url: nextPhotoUrl,
        edit_history: nextHistory,
      },
    };
  } catch (error) {
    if (uploadedUrl) await deleteBlobSafely(uploadedUrl, "MEMBERSHIP_CARD_PHOTO_CLEANUP_FAILED");
    console.error("MEMBERSHIP_CARD_UPDATE_FAILED", error);
    return { success: false, error: classifyCredentialDbError(error, "MEMBERSHIP_CARD_UPDATE_FAILED") };
  }
}

export async function revokeCertificate(input: unknown) {
  if (!(await isAdminAuthorized())) return { success: false, error: "UNAUTHORIZED" };
  const parsed = CertificateIdSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "INVALID_INPUT" };

  try {
    const existing = await sql`
      SELECT certificate_url FROM public.certificates
      WHERE id = ${parsed.data.certificateId}
      LIMIT 1
    `;
    if (existing.length === 0) return { success: false, error: "NOT_FOUND" };
    const previousUrl = (existing[0]?.certificate_url as string | null) ?? null;

    const rows = await sql`
      UPDATE public.certificates
      SET revoked_at = COALESCE(revoked_at, NOW()),
          revoked_reason = ${parsed.data.reason ?? null},
          certificate_url = NULL,
          updated_at = NOW()
      WHERE id = ${parsed.data.certificateId}
      RETURNING id::text AS id, revoked_at::text AS revoked_at
    `;
    if (rows.length === 0) return { success: false, error: "NOT_FOUND" };
    if (previousUrl) await deleteBlobSafely(previousUrl, "CERTIFICATE_FILE_CLEANUP_FAILED");
    revalidatePath("/admin/certificates");
    revalidatePath("/certifications");
    revalidatePath("/dashboard/certificates");
    return { success: true, revokedAt: (rows[0]?.revoked_at as string | undefined) ?? new Date().toISOString() };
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
    await sql`
      SELECT holder_name, holder_institution, member_since, photo_url
      FROM public.membership_cards
      LIMIT 0
    `;
    const customCode = parsed.data.codeMode === "custom" ? parsed.data.customCode ?? null : null;
    const issued = await insertWithOptionalUpload(parsed.data.photoFile, {
      upload: async (photoFile) => {
        const photo = await put(
          `membership-cards/${Date.now()}-${randomBytes(8).toString("hex")}`,
          photoFile,
          { access: "private", contentType: photoFile.type, ...(getPrivateBlobToken() ? { token: getPrivateBlobToken() } : {}) }
        );
        return photo.url;
      },
      persist: async (photoUrl) => issueCredentialWithCode({
        customCode,
        generateCode: () => generateCode("BA-CARD"),
        codeExists: credentialCodeExists,
        insert: (code) => insertForCredentialHolder(parsed.data, async (holder) => {
          const rows = await sql`
            INSERT INTO public.membership_cards
              (student_id, holder_name, holder_institution, programme, member_since,
               card_code, card_url, photo_url, validity_end, issued_at)
            VALUES
              (${holder.studentId}::uuid, ${holder.holderName},
               ${parsed.data.holderInstitution ?? null}, ${parsed.data.programme?.trim() || null},
               ${parsed.data.memberSince ?? null}::date,
               ${code}, NULL, ${photoUrl}, ${parsed.data.validityEnd ?? null}::date, NOW())
            ON CONFLICT (card_code) DO NOTHING
            RETURNING id::text AS id, card_code
          `;
          return (rows[0] as { id: string; card_code: string } | undefined) ?? null;
        }),
      }),
      remove: (url) => deleteBlobSafely(url, "MEMBERSHIP_CARD_PHOTO_CLEANUP_FAILED"),
    });
    if (!issued.success) {
      return {
        success: false,
        error: issued.error === "CODE_GENERATION_FAILED"
          ? "CARD_CODE_GENERATION_FAILED"
          : issued.error === "UPLOAD_FAILED"
            ? "CARD_PHOTO_UPLOAD_FAILED"
            : issued.error,
      };
    }
    revalidatePath("/admin/membership-cards");
    revalidatePath("/dashboard/MembershipCard");
    revalidatePath("/certifications");
    return { success: true, cardId: issued.record.id, cardCode: issued.record.card_code };
  } catch (error) {
    console.error("MEMBERSHIP_CARD_ISSUE_FAILED", error);
    return { success: false, error: classifyCredentialDbError(error, "MEMBERSHIP_CARD_ISSUE_FAILED") };
  }
}

export async function changeCredentialCode(input: unknown) {
  try {
    const result = await executeCredentialCodeChange(input, {
      isAdminAuthorized,
      parseInput: (value) => CredentialCodeUpdateSchema.safeParse(value),
      codeExists: credentialCodeExists,
      update: async ({ kind, credentialId, code }) => {
        const rows = kind === "certificate"
          ? await sql`
          UPDATE public.certificates
          SET certificate_code = ${code},
              updated_at = NOW()
          WHERE id::text = ${credentialId}
          RETURNING id::text AS id
        `
          : await sql`
          UPDATE public.membership_cards
          SET card_code = ${code},
              updated_at = NOW()
          WHERE id::text = ${credentialId}
          RETURNING id::text AS id
        `;
        return rows.length > 0;
      },
    });
    if (!result.success) return result;
    revalidatePath(result.kind === "certificate" ? "/admin/certificates" : "/admin/membership-cards");
    revalidatePath("/certifications");
    revalidatePath(result.kind === "certificate" ? "/dashboard/certificates" : "/dashboard/MembershipCard");
    return { success: true, code: result.code };
  } catch (error) {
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
    const result = await replaceStoredPhoto(
      (existing[0] as { photo_url: string | null }).photo_url,
      {
        upload: async () => {
          const photo = await put(
            `membership-cards/${Date.now()}-${randomBytes(8).toString("hex")}`,
            parsed.data.photoFile,
            { access: "private", contentType: parsed.data.photoFile.type, ...(getPrivateBlobToken() ? { token: getPrivateBlobToken() } : {}) }
          );
          return photo.url;
        },
        persist: async (photoUrl) => {
          const rows = await sql`
            UPDATE public.membership_cards
            SET photo_url = ${photoUrl}, updated_at = NOW()
            WHERE id::text = ${parsed.data.cardId}
            RETURNING id::text AS id
          `;
          return rows.length > 0
            ? { success: true as const }
            : { success: false as const, error: "NOT_FOUND" as const };
        },
        remove: (url) => deleteBlobSafely(url, "MEMBERSHIP_CARD_PHOTO_CLEANUP_FAILED"),
      }
    );
    if (!result.success) return result;
    revalidatePath("/admin/membership-cards");
    revalidatePath("/certifications");
    revalidatePath("/dashboard/MembershipCard");
    return { success: true };
  } catch (error) {
    console.error("MEMBERSHIP_CARD_PHOTO_UPDATE_FAILED", error);
    return { success: false, error: "MEMBERSHIP_CARD_PHOTO_UPDATE_FAILED" };
  }
}

export async function removeMembershipCardPhoto(input: unknown) {
  if (!(await isAdminAuthorized())) return { success: false, error: "UNAUTHORIZED" };
  const parsed = MembershipPhotoRemoveSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "INVALID_INPUT" };

  try {
    const existing = await sql`
      SELECT photo_url FROM public.membership_cards
      WHERE id::text = ${parsed.data.cardId}
      LIMIT 1
    `;
    if (existing.length === 0) return { success: false, error: "NOT_FOUND" };
    const photoUrl = (existing[0] as { photo_url: string | null }).photo_url;
    const rows = await sql`
      UPDATE public.membership_cards
      SET photo_url = NULL, updated_at = NOW()
      WHERE id::text = ${parsed.data.cardId}
      RETURNING id::text AS id
    `;
    if (rows.length === 0) return { success: false, error: "NOT_FOUND" };
    if (photoUrl) await deleteBlobSafely(photoUrl, "MEMBERSHIP_CARD_PHOTO_CLEANUP_FAILED");
    revalidatePath("/admin/membership-cards");
    revalidatePath("/certifications");
    revalidatePath("/dashboard/MembershipCard");
    return { success: true };
  } catch (error) {
    console.error("MEMBERSHIP_CARD_PHOTO_REMOVE_FAILED", error);
    return { success: false, error: "MEMBERSHIP_CARD_PHOTO_REMOVE_FAILED" };
  }
}

export async function archiveCertificate(input: unknown) {
  if (!(await isAdminAuthorized())) return { success: false, error: "UNAUTHORIZED" };
  const parsed = CertificateIdSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "INVALID_INPUT" };

  try {
    const existing = await sql`
      SELECT certificate_url FROM public.certificates
      WHERE id::text = ${parsed.data.certificateId}
      LIMIT 1
    `;
    if (existing.length === 0) return { success: false, error: "NOT_FOUND" };
    const previousUrl = (existing[0]?.certificate_url as string | null) ?? null;

    const rows = await sql`
      UPDATE public.certificates
      SET archived_at = COALESCE(archived_at, NOW()),
          certificate_url = NULL,
          updated_at = NOW()
      WHERE id::text = ${parsed.data.certificateId}
      RETURNING id::text AS id, archived_at::text AS archived_at
    `;
    if (rows.length === 0) return { success: false, error: "NOT_FOUND" };
    if (previousUrl) await deleteBlobSafely(previousUrl, "CERTIFICATE_FILE_CLEANUP_FAILED");
    revalidatePath("/admin/certificates");
    revalidatePath("/dashboard/certificates");
    revalidatePath("/certifications");
    return { success: true, archivedAt: (rows[0]?.archived_at as string | undefined) ?? new Date().toISOString() };
  } catch (error) {
    console.error("CERTIFICATE_ARCHIVE_FAILED", error);
    return { success: false, error: classifyCredentialDbError(error, "CERTIFICATE_ARCHIVE_FAILED") };
  }
}

export async function restoreCertificate(input: unknown) {
  if (!(await isAdminAuthorized())) return { success: false, error: "UNAUTHORIZED" };
  const parsed = CertificateIdSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "INVALID_INPUT" };

  try {
    const rows = await sql`
      UPDATE public.certificates
      SET archived_at = NULL,
          updated_at = NOW()
      WHERE id::text = ${parsed.data.certificateId}
      RETURNING id::text AS id
    `;
    if (rows.length === 0) return { success: false, error: "NOT_FOUND" };
    revalidatePath("/admin/certificates");
    revalidatePath("/dashboard/certificates");
    revalidatePath("/certifications");
    return { success: true, archivedAt: null };
  } catch (error) {
    console.error("CERTIFICATE_RESTORE_FAILED", error);
    return { success: false, error: classifyCredentialDbError(error, "CERTIFICATE_RESTORE_FAILED") };
  }
}

export async function archiveMembershipCard(input: unknown) {
  if (!(await isAdminAuthorized())) return { success: false, error: "UNAUTHORIZED" };
  const parsed = CardIdSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "INVALID_INPUT" };

  try {
    const existing = await sql`
      SELECT photo_url FROM public.membership_cards
      WHERE id::text = ${parsed.data.cardId}
      LIMIT 1
    `;
    if (existing.length === 0) return { success: false, error: "NOT_FOUND" };
    const previousPhotoUrl = (existing[0]?.photo_url as string | null) ?? null;

    const rows = await sql`
      UPDATE public.membership_cards
      SET archived_at = COALESCE(archived_at, NOW()),
          photo_url = NULL,
          updated_at = NOW()
      WHERE id::text = ${parsed.data.cardId}
      RETURNING id::text AS id, archived_at::text AS archived_at
    `;
    if (rows.length === 0) return { success: false, error: "NOT_FOUND" };
    if (previousPhotoUrl) await deleteBlobSafely(previousPhotoUrl, "MEMBERSHIP_CARD_PHOTO_CLEANUP_FAILED");
    revalidatePath("/admin/membership-cards");
    revalidatePath("/dashboard/MembershipCard");
    revalidatePath("/certifications");
    return { success: true, archivedAt: (rows[0]?.archived_at as string | undefined) ?? new Date().toISOString() };
  } catch (error) {
    console.error("MEMBERSHIP_CARD_ARCHIVE_FAILED", error);
    return { success: false, error: classifyCredentialDbError(error, "MEMBERSHIP_CARD_ARCHIVE_FAILED") };
  }
}

export async function restoreMembershipCard(input: unknown) {
  if (!(await isAdminAuthorized())) return { success: false, error: "UNAUTHORIZED" };
  const parsed = CardIdSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "INVALID_INPUT" };

  try {
    const rows = await sql`
      UPDATE public.membership_cards
      SET archived_at = NULL,
          updated_at = NOW()
      WHERE id::text = ${parsed.data.cardId}
      RETURNING id::text AS id
    `;
    if (rows.length === 0) return { success: false, error: "NOT_FOUND" };
    revalidatePath("/admin/membership-cards");
    revalidatePath("/dashboard/MembershipCard");
    revalidatePath("/certifications");
    return { success: true, archivedAt: null };
  } catch (error) {
    console.error("MEMBERSHIP_CARD_RESTORE_FAILED", error);
    return { success: false, error: classifyCredentialDbError(error, "MEMBERSHIP_CARD_RESTORE_FAILED") };
  }
}

export async function revokeMembershipCard(input: unknown) {
  if (!(await isAdminAuthorized())) return { success: false, error: "UNAUTHORIZED" };
  const parsed = CardIdSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "INVALID_INPUT" };

  try {
    const existing = await sql`
      SELECT photo_url FROM public.membership_cards
      WHERE id = ${parsed.data.cardId}
      LIMIT 1
    `;
    if (existing.length === 0) return { success: false, error: "NOT_FOUND" };
    const previousPhotoUrl = (existing[0]?.photo_url as string | null) ?? null;

    const rows = await sql`
      UPDATE public.membership_cards
      SET revoked_at = COALESCE(revoked_at, NOW()),
          revoked_reason = ${parsed.data.reason ?? null},
          photo_url = NULL,
          updated_at = NOW()
      WHERE id = ${parsed.data.cardId}
      RETURNING id::text AS id, revoked_at::text AS revoked_at
    `;
    if (rows.length === 0) return { success: false, error: "NOT_FOUND" };
    if (previousPhotoUrl) await deleteBlobSafely(previousPhotoUrl, "MEMBERSHIP_CARD_PHOTO_CLEANUP_FAILED");
    revalidatePath("/admin/membership-cards");
    revalidatePath("/certifications");
    revalidatePath("/dashboard/MembershipCard");
    return { success: true, revokedAt: (rows[0]?.revoked_at as string | undefined) ?? new Date().toISOString() };
  } catch (error) {
    console.error("MEMBERSHIP_CARD_REVOKE_FAILED", error);
    return { success: false, error: "MEMBERSHIP_CARD_REVOKE_FAILED" };
  }
}

export async function searchStudentsForCredentials(input: unknown) {
  if (!(await isAdminAuthorized())) return { success: false, data: [] };
  const parsed = StudentSearchSchema.safeParse(input);
  if (!parsed.success) return { success: false, data: [] };
  if (activeStudentSearches >= MAX_CONCURRENT_STUDENT_SEARCHES) {
    return { success: false, data: [] };
  }

  activeStudentSearches += 1;
  const startedAt = Date.now();
  try {
    const pattern = `%${parsed.data.query.toLowerCase()}%`;
    const rows = await sql`
      SELECT id::text AS id, student_id, name, email
      FROM public.students
      WHERE lower(student_id) LIKE ${pattern}
         OR lower(name) LIKE ${pattern}
         OR lower(email) LIKE ${pattern}
      ORDER BY lower(name) ASC
      LIMIT 20
    `;
    console.log("STUDENT_SEARCH_TIMING", {
      queryLength: parsed.data.query.length,
      rows: rows.length,
      dbMs: Date.now() - startedAt,
    });
    return { success: true, data: rows };
  } catch (error) {
    console.error("STUDENT_SEARCH_FAILED", { dbMs: Date.now() - startedAt, error });
    return { success: false, data: [] };
  } finally {
    activeStudentSearches -= 1;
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
            SELECT cert.certificate_code, cert.student_id::text AS student_id,
                   cert.issued_at, cert.revoked_at, cert.archived_at,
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
            SELECT cert.certificate_code, cert.student_id::text AS student_id,
                   cert.issued_at, cert.revoked_at,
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
            SELECT mc.card_code, mc.student_id::text AS student_id,
                   mc.issued_at, mc.validity_end, mc.member_since,
                   mc.revoked_at, mc.archived_at, mc.card_url, mc.photo_url,
                   COALESCE(s.name, mc.holder_name) AS holder_name, mc.holder_institution
            FROM public.membership_cards mc
            LEFT JOIN public.students s ON s.id = mc.student_id
            WHERE mc.card_code = ${code}
            LIMIT 1
          `;
        } catch (error) {
          if (!isMissingColumn(error)) throw error;
          rows = await sql`
            SELECT mc.card_code, mc.student_id::text AS student_id, mc.issued_at, mc.validity_end,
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
