"use server";

import { randomBytes } from "crypto";
import { revalidatePath } from "next/cache";
import { del, put } from "@vercel/blob";
import { sql } from "@/lib/db";
import { isAdminAuthorized } from "@/lib/session";
import { hashPassword } from "@/lib/password";
import { classifyBlobConfigError, getPrivateBlobToken, isPrivateVercelBlobUrl } from "@/lib/private-blob";
import {
  StudentCreateSchema,
  StudentEditSchema,
  StudentIdParamSchema,
  computeStudentEditDiff,
  type StudentEditEntry,
} from "@/lib/student-admin";

async function deleteBlobSafely(url: string): Promise<void> {
  try {
    const refs = await sql`
      SELECT 1 FROM public.certificates WHERE certificate_url = ${url}
      UNION ALL
      SELECT 1 FROM public.membership_cards WHERE photo_url = ${url} OR card_url = ${url}
      UNION ALL
      SELECT 1 FROM public.courses WHERE certificate_template_url = ${url} OR image_url = ${url}
      UNION ALL
      SELECT 1 FROM public.students WHERE photo_url = ${url} OR membership_card_url = ${url}
      LIMIT 1
    `;
    if (refs.length > 0) return;
    const token = isPrivateVercelBlobUrl(url) ? getPrivateBlobToken() : process.env.BLOB_READ_WRITE_TOKEN;
    await del(url, token ? { token } : undefined);
  } catch (err) {
    console.error("STUDENT_PHOTO_CLEANUP_FAILED", err);
  }
}

function classifyStudentError(error: unknown, fallback: string): string {
  const code = typeof error === "object" && error !== null && "code" in error
    ? String((error as { code?: unknown }).code ?? "")
    : "";
  if (code === "42703" || code === "42P01") return "DATABASE_MIGRATION_MISSING";
  if (code === "23505") return "DUPLICATE_STUDENT";
  return fallback;
}

export async function createStudent(input: unknown) {
  if (!(await isAdminAuthorized())) return { success: false as const, error: "UNAUTHORIZED" };
  const parsed = StudentCreateSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false as const,
      error: "INVALID_INPUT",
      fieldMessage: parsed.error.issues[0]?.message ?? "Check the required fields and try again.",
    };
  }

  let uploadedUrl: string | null = null;
  try {
    const existing = await sql`
      SELECT id::text AS id, student_id, email
      FROM public.students
      WHERE lower(email) = ${parsed.data.email}
         OR upper(student_id) = ${parsed.data.studentId}
      LIMIT 1
    `;
    if (existing.length > 0) {
      const row = existing[0] as { student_id?: string; email?: string };
      if (row.student_id?.toUpperCase() === parsed.data.studentId) {
        return { success: false as const, error: "STUDENT_ID_IN_USE" };
      }
      return { success: false as const, error: "EMAIL_IN_USE" };
    }

    if (parsed.data.photoFile) {
      try {
        const blob = await put(
          `students/${Date.now()}-${randomBytes(8).toString("hex")}`,
          parsed.data.photoFile,
          { access: "private", contentType: parsed.data.photoFile.type, ...(getPrivateBlobToken() ? { token: getPrivateBlobToken() } : {}) }
        );
        uploadedUrl = blob.url;
      } catch (uploadErr) {
        console.error("STUDENT_PHOTO_UPLOAD_FAILED", uploadErr);
        return { success: false as const, error: classifyBlobConfigError(uploadErr) ?? "STUDENT_PHOTO_UPLOAD_FAILED" };
      }
    }

    const randomPassword = randomBytes(18).toString("base64url");
    const rows = await sql`
      INSERT INTO public.students
        (name, email, student_id, access_code, rank, progress, institution, photo_url, edit_history)
      VALUES
        (${parsed.data.name}, ${parsed.data.email}, ${parsed.data.studentId},
         ${hashPassword(randomPassword)}, 'STUDENT', 0,
         ${parsed.data.institution || null}, ${uploadedUrl}, '[]'::jsonb)
      RETURNING id::text AS id, student_id, name, email, institution, photo_url,
                archived_at::text AS archived_at, edit_history
    `;
    const created = rows[0] as {
      id: string;
      student_id: string;
      name: string;
      email: string;
      institution: string | null;
      photo_url: string | null;
      archived_at: string | null;
      edit_history: StudentEditEntry[] | null;
    } | undefined;
    if (!created) {
      if (uploadedUrl) await deleteBlobSafely(uploadedUrl);
      return { success: false as const, error: "STUDENT_CREATE_FAILED" };
    }

    revalidatePath("/admin/students");
    return {
      success: true as const,
      student: {
        ...created,
        certificate_count: 0,
        card_count: 0,
      },
    };
  } catch (error) {
    if (uploadedUrl) await deleteBlobSafely(uploadedUrl);
    console.error("STUDENT_CREATE_FAILED", error);
    return { success: false as const, error: classifyStudentError(error, "STUDENT_CREATE_FAILED") };
  }
}

export async function updateStudent(input: unknown) {
  if (!(await isAdminAuthorized())) return { success: false as const, error: "UNAUTHORIZED" };
  const parsed = StudentEditSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false as const,
      error: "INVALID_INPUT",
      fieldMessage: parsed.error.issues[0]?.message ?? "Check the required fields and try again.",
    };
  }

  let uploadedUrl: string | null = null;
  try {
    const existingRows = await sql`
      SELECT id::text AS id, name, student_id, email, institution, photo_url, edit_history
      FROM public.students
      WHERE id::text = ${parsed.data.id}
      LIMIT 1
    `;
    const existing = existingRows[0] as {
      id: string;
      name: string | null;
      student_id: string | null;
      email: string | null;
      institution: string | null;
      photo_url: string | null;
      edit_history: StudentEditEntry[] | null;
    } | undefined;
    if (!existing) return { success: false as const, error: "NOT_FOUND" };

    const dup = await sql`
      SELECT id::text AS id, student_id, email
      FROM public.students
      WHERE id::text <> ${parsed.data.id}
        AND (lower(email) = ${parsed.data.email} OR upper(student_id) = ${parsed.data.studentId})
      LIMIT 1
    `;
    if (dup.length > 0) {
      const row = dup[0] as { student_id?: string; email?: string };
      if (row.student_id?.toUpperCase() === parsed.data.studentId) {
        return { success: false as const, error: "STUDENT_ID_IN_USE" };
      }
      return { success: false as const, error: "EMAIL_IN_USE" };
    }

    if (parsed.data.photoFile) {
      try {
        const blob = await put(
          `students/${Date.now()}-${randomBytes(8).toString("hex")}`,
          parsed.data.photoFile,
          { access: "private", contentType: parsed.data.photoFile.type, ...(getPrivateBlobToken() ? { token: getPrivateBlobToken() } : {}) }
        );
        uploadedUrl = blob.url;
      } catch (uploadErr) {
        console.error("STUDENT_PHOTO_UPLOAD_FAILED", uploadErr);
        return { success: false as const, error: classifyBlobConfigError(uploadErr) ?? "STUDENT_PHOTO_UPLOAD_FAILED" };
      }
    }

    const nextInstitution = parsed.data.institution?.trim() || null;
    const nextPhotoUrl = uploadedUrl ?? existing.photo_url;
    const diffEntry = computeStudentEditDiff(existing, {
      name: parsed.data.name,
      student_id: parsed.data.studentId,
      email: parsed.data.email,
      institution: nextInstitution,
      photo_url: nextPhotoUrl,
    });

    if (!diffEntry) {
      return {
        success: true as const,
        updated: {
          name: existing.name ?? parsed.data.name,
          student_id: existing.student_id ?? parsed.data.studentId,
          email: existing.email ?? parsed.data.email,
          institution: existing.institution,
          photo_url: existing.photo_url,
          edit_history: Array.isArray(existing.edit_history) ? existing.edit_history : [],
        },
      };
    }

    const priorHistory = Array.isArray(existing.edit_history) ? existing.edit_history : [];
    const nextHistory = [...priorHistory, diffEntry].slice(-20);

    const rows = await sql`
      UPDATE public.students
      SET name = ${parsed.data.name},
          student_id = ${parsed.data.studentId},
          email = ${parsed.data.email},
          institution = ${nextInstitution},
          photo_url = ${nextPhotoUrl},
          edit_history = ${JSON.stringify(nextHistory)}::jsonb,
          updated_at = NOW()
      WHERE id::text = ${parsed.data.id}
      RETURNING id::text AS id
    `;
    if (rows.length === 0) {
      if (uploadedUrl) await deleteBlobSafely(uploadedUrl);
      return { success: false as const, error: "NOT_FOUND" };
    }

    if (uploadedUrl && existing.photo_url && existing.photo_url !== uploadedUrl) {
      await deleteBlobSafely(existing.photo_url);
    }

    revalidatePath("/admin/students");
    revalidatePath(`/admin/students/${parsed.data.id}`);
    return {
      success: true as const,
      updated: {
        name: parsed.data.name,
        student_id: parsed.data.studentId,
        email: parsed.data.email,
        institution: nextInstitution,
        photo_url: nextPhotoUrl,
        edit_history: nextHistory,
      },
    };
  } catch (error) {
    if (uploadedUrl) await deleteBlobSafely(uploadedUrl);
    console.error("STUDENT_UPDATE_FAILED", error);
    return { success: false as const, error: classifyStudentError(error, "STUDENT_UPDATE_FAILED") };
  }
}

export async function archiveStudent(input: unknown) {
  if (!(await isAdminAuthorized())) return { success: false as const, error: "UNAUTHORIZED" };
  const parsed = StudentIdParamSchema.safeParse(input);
  if (!parsed.success) return { success: false as const, error: "INVALID_INPUT" };

  try {
    const rows = await sql`
      UPDATE public.students
      SET archived_at = COALESCE(archived_at, NOW()),
          updated_at = NOW()
      WHERE id::text = ${parsed.data.id}
      RETURNING id::text AS id, archived_at::text AS archived_at
    `;
    if (rows.length === 0) return { success: false as const, error: "NOT_FOUND" };
    revalidatePath("/admin/students");
    revalidatePath(`/admin/students/${parsed.data.id}`);
    return {
      success: true as const,
      archivedAt: (rows[0]?.archived_at as string | undefined) ?? new Date().toISOString(),
    };
  } catch (error) {
    console.error("STUDENT_ARCHIVE_FAILED", error);
    return { success: false as const, error: classifyStudentError(error, "STUDENT_ARCHIVE_FAILED") };
  }
}

export async function restoreStudent(input: unknown) {
  if (!(await isAdminAuthorized())) return { success: false as const, error: "UNAUTHORIZED" };
  const parsed = StudentIdParamSchema.safeParse(input);
  if (!parsed.success) return { success: false as const, error: "INVALID_INPUT" };

  try {
    const rows = await sql`
      UPDATE public.students
      SET archived_at = NULL,
          updated_at = NOW()
      WHERE id::text = ${parsed.data.id}
      RETURNING id::text AS id
    `;
    if (rows.length === 0) return { success: false as const, error: "NOT_FOUND" };
    revalidatePath("/admin/students");
    revalidatePath(`/admin/students/${parsed.data.id}`);
    return { success: true as const, archivedAt: null };
  } catch (error) {
    console.error("STUDENT_RESTORE_FAILED", error);
    return { success: false as const, error: classifyStudentError(error, "STUDENT_RESTORE_FAILED") };
  }
}
