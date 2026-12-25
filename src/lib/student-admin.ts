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

export interface StudentStoreRecord {
  id: string;
  student_id: string;
  name: string;
  email: string;
  institution: string | null;
  photo_url: string | null;
  archived_at: string | null;
  edit_history: StudentEditEntry[];
}

export function filterStudentsForPicker(
  students: StudentStoreRecord[],
  query: string
): StudentStoreRecord[] {
  const q = query.trim().toLowerCase();
  return students.filter((student) => {
    if (student.archived_at) return false;
    if (!q) return true;
    return (
      student.name.toLowerCase().includes(q) ||
      student.student_id.toLowerCase().includes(q) ||
      student.email.toLowerCase().includes(q)
    );
  });
}

export function createInMemoryStudentWorkflow(initial: StudentStoreRecord[] = []) {
  const records = initial.map((r) => ({ ...r, edit_history: [...r.edit_history] }));
  let nextSeq = records.length + 1;

  return {
    records,
    listActive() {
      return records.filter((r) => !r.archived_at);
    },
    listArchived() {
      return records.filter((r) => Boolean(r.archived_at));
    },
    searchPicker(query: string) {
      return filterStudentsForPicker(records, query);
    },
    create(input: unknown) {
      const parsed = StudentCreateSchema.safeParse(input);
      if (!parsed.success) {
        return {
          success: false as const,
          error: "INVALID_INPUT" as const,
          message: parsed.error.issues[0]?.message ?? "Invalid input",
        };
      }
      const duplicateId = records.find(
        (r) => r.student_id.toUpperCase() === parsed.data.studentId
      );
      if (duplicateId) {
        return { success: false as const, error: "STUDENT_ID_IN_USE" as const };
      }
      const duplicateEmail = records.find(
        (r) => r.email.toLowerCase() === parsed.data.email
      );
      if (duplicateEmail) {
        return { success: false as const, error: "EMAIL_IN_USE" as const };
      }
      const created: StudentStoreRecord = {
        id: `stu-${nextSeq++}`,
        student_id: parsed.data.studentId,
        name: parsed.data.name,
        email: parsed.data.email,
        institution: parsed.data.institution?.trim() || null,
        photo_url: null,
        archived_at: null,
        edit_history: [],
      };
      records.push(created);
      return { success: true as const, student: created };
    },
    edit(input: unknown, changedAt = new Date().toISOString()) {
      const parsed = StudentEditSchema.safeParse(input);
      if (!parsed.success) {
        return { success: false as const, error: "INVALID_INPUT" as const };
      }
      const existing = records.find((r) => r.id === parsed.data.id);
      if (!existing) {
        return { success: false as const, error: "NOT_FOUND" as const };
      }
      const dupId = records.find(
        (r) => r.id !== existing.id && r.student_id.toUpperCase() === parsed.data.studentId
      );
      if (dupId) return { success: false as const, error: "STUDENT_ID_IN_USE" as const };
      const dupEmail = records.find(
        (r) => r.id !== existing.id && r.email.toLowerCase() === parsed.data.email
      );
      if (dupEmail) return { success: false as const, error: "EMAIL_IN_USE" as const };

      const diff = computeStudentEditDiff(
        existing,
        {
          name: parsed.data.name,
          student_id: parsed.data.studentId,
          email: parsed.data.email,
          institution: parsed.data.institution?.trim() || null,
          photo_url: existing.photo_url,
        },
        changedAt
      );
      existing.name = parsed.data.name;
      existing.student_id = parsed.data.studentId;
      existing.email = parsed.data.email;
      existing.institution = parsed.data.institution?.trim() || null;
      if (diff) existing.edit_history.push(diff);
      return { success: true as const, student: existing, diff };
    },
    archive(id: string, archivedAt = new Date().toISOString()) {
      const existing = records.find((r) => r.id === id);
      if (!existing) return { success: false as const, error: "NOT_FOUND" as const };
      existing.archived_at = existing.archived_at ?? archivedAt;
      return { success: true as const, student: existing };
    },
    restore(id: string) {
      const existing = records.find((r) => r.id === id);
      if (!existing) return { success: false as const, error: "NOT_FOUND" as const };
      existing.archived_at = null;
      return { success: true as const, student: existing };
    },
  };
}
