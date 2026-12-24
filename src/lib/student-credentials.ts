import { z } from "zod";

export const StudentCredentialSchema = z.object({
  kind: z.enum(["certificate", "membership-card"]),
  id: z.string().uuid(),
});

export async function executeGetStudentCredential(
  requestedKind: "certificate" | "membership-card",
  requestedId: string,
  getStudentId: () => Promise<string | null>,
  findRecord: (
    studentId: string,
    kind: "certificate" | "membership-card",
    id: string
  ) => Promise<unknown | null>
) {
  const parsed = StudentCredentialSchema.safeParse({ kind: requestedKind, id: requestedId });
  if (!parsed.success) return { success: false, error: "INVALID_INPUT" as const };
  const studentId = await getStudentId();
  if (!studentId) return { success: false, error: "UNAUTHORIZED" as const };
  const record = await findRecord(studentId, parsed.data.kind, parsed.data.id);
  return record
    ? { success: true as const, data: record }
    : { success: false as const, error: "NOT_FOUND" as const };
}
