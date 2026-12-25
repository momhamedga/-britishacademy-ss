import { z } from "zod";

const StudentPhotoSchema = z.custom<File>((value) => {
  if (typeof File === "undefined" || !(value instanceof File)) return false;
  return (
    value.size > 0 &&
    value.size <= 4 * 1024 * 1024 &&
    ["image/jpeg", "image/png", "image/webp"].includes(value.type)
  );
}, "Choose a JPG, PNG, or WebP photo no larger than 4 MB.").nullable().optional();

export const StudentCreateSchema = z.object({
  name: z.string().trim().min(1, "Enter the student's name.").max(200),
  studentId: z
    .string()
    .trim()
    .min(3, "Enter a student ID.")
    .max(64)
    .transform((value) => value.toUpperCase()),
  email: z.string().trim().email("Enter a valid email address.").max(200).transform((v) => v.toLowerCase()),
  institution: z.string().trim().max(200).nullable().optional(),
  photoFile: StudentPhotoSchema,
});

export const StudentEditSchema = z.object({
  id: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1, "Enter the student's name.").max(200),
  studentId: z
    .string()
    .trim()
    .min(3, "Enter a student ID.")
    .max(64)
    .transform((value) => value.toUpperCase()),
  email: z.string().trim().email("Enter a valid email address.").max(200).transform((v) => v.toLowerCase()),
  institution: z.string().trim().max(200).nullable().optional(),
  photoFile: StudentPhotoSchema,
});

export const StudentIdParamSchema = z.object({
  id: z.string().trim().min(1).max(64),
});

export function generateStudentId(year = new Date().getUTCFullYear()): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let suffix = "";
  if (typeof globalThis.crypto !== "undefined" && typeof globalThis.crypto.getRandomValues === "function") {
    const bytes = new Uint8Array(4);
    globalThis.crypto.getRandomValues(bytes);
    for (let i = 0; i < 4; i += 1) {
      suffix += alphabet[bytes[i] % alphabet.length];
    }
  } else {
    suffix = Math.random().toString(36).slice(2, 6).toUpperCase().padEnd(4, "X");
  }
  return `BA-${year}-${suffix}`;
}

export interface StudentEditEntry {
  changedByRole: string;
  changedAt: string;
  changes: Record<string, { from: unknown; to: unknown }>;
}

export function computeStudentEditDiff(
  before: {
    name: string | null;
    student_id: string | null;
    email: string | null;
    institution: string | null;
    photo_url: string | null;
  },
  after: {
    name: string;
    student_id: string;
    email: string;
    institution: string | null;
    photo_url: string | null;
  },
  changedAt = new Date().toISOString()
): StudentEditEntry | null {
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  const record = (field: string, prev: unknown, next: unknown) => {
    if ((prev ?? null) !== (next ?? null)) {
      changes[field] = { from: prev ?? null, to: next ?? null };
    }
  };
  record("name", before.name, after.name);
  record("studentId", before.student_id, after.student_id);
  record("email", before.email, after.email);
  record("institution", before.institution, after.institution);
  record("photoUrl", before.photo_url, after.photo_url);

  if (Object.keys(changes).length === 0) return null;
  return {
    changedByRole: "admin",
    changedAt,
    changes,
  };
}
