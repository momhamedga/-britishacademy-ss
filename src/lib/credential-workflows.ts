export interface CredentialHolderInput {
  holderType: "existing-student" | "new-person";
  studentId?: string | null;
  holderName?: string | null;
}

export interface CredentialHolderColumns {
  studentId: string | null;
  holderName: string | null;
}

function hasValue(value: string | null | undefined): boolean {
  return Boolean(value?.trim());
}

export async function insertForCredentialHolder<T>(
  input: CredentialHolderInput,
  insert: (holder: CredentialHolderColumns) => Promise<T>
): Promise<T> {
  const hasStudent = hasValue(input.studentId);
  const hasName = hasValue(input.holderName);
  if (hasStudent === hasName) {
    throw new Error("A credential must have exactly one holder.");
  }
  if (
    (input.holderType === "existing-student" && (!hasStudent || hasName)) ||
    (input.holderType === "new-person" && (hasStudent || !hasName))
  ) {
    throw new Error("The selected credential holder is invalid.");
  }
  return insert({
    studentId: input.holderType === "existing-student" ? input.studentId?.trim() ?? null : null,
    holderName: input.holderType === "new-person" ? input.holderName?.trim() ?? null : null,
  });
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "23505";
}

export async function issueCredentialWithCode<T>({
  customCode,
  generateCode,
  codeExists,
  insert,
}: {
  customCode: string | null;
  generateCode: () => string;
  codeExists: (code: string) => Promise<boolean>;
  insert: (code: string) => Promise<T | null>;
}): Promise<
  | { success: true; code: string; record: T }
  | { success: false; error: "CODE_ALREADY_IN_USE" | "CODE_GENERATION_FAILED" }
> {
  if (customCode && await codeExists(customCode)) {
    return { success: false, error: "CODE_ALREADY_IN_USE" };
  }

  const attempts = customCode ? 1 : 5;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const code = customCode ?? generateCode();
    if (!customCode && await codeExists(code)) continue;
    try {
      const record = await insert(code);
      if (record) return { success: true, code, record };
      if (customCode) return { success: false, error: "CODE_ALREADY_IN_USE" };
    } catch (error) {
      if (isUniqueViolation(error)) {
        if (customCode) return { success: false, error: "CODE_ALREADY_IN_USE" };
        continue;
      }
      throw error;
    }
  }
  return { success: false, error: "CODE_GENERATION_FAILED" };
}

export async function executeCredentialCodeChange(
  input: unknown,
  dependencies: {
    isAdminAuthorized: () => Promise<boolean>;
    parseInput: (input: unknown) =>
      | { success: true; data: { kind: "certificate" | "membership-card"; credentialId: string; code: string } }
      | { success: false };
    codeExists: (
      code: string,
      except: { kind: "certificate" | "membership-card"; credentialId: string }
    ) => Promise<boolean>;
    update: (input: {
      kind: "certificate" | "membership-card";
      credentialId: string;
      code: string;
    }) => Promise<boolean>;
  }
) {
  if (!(await dependencies.isAdminAuthorized())) {
    return { success: false as const, error: "UNAUTHORIZED" };
  }
  const parsed = dependencies.parseInput(input);
  if (!parsed.success) return { success: false as const, error: "INVALID_INPUT" };

  const { kind, credentialId, code } = parsed.data;
  if (await dependencies.codeExists(code, { kind, credentialId })) {
    return { success: false as const, error: "CODE_ALREADY_IN_USE" };
  }
  if (!(await dependencies.update({ kind, credentialId, code }))) {
    return { success: false as const, error: "NOT_FOUND" };
  }
  return { success: true as const, kind, code };
}

export function classifyCredentialDbError(
  error: unknown,
  fallback: string
): string {
  const code = typeof error === "object" && error !== null && "code" in error
    ? String((error as { code?: unknown }).code ?? "")
    : "";
  if (code === "42703" || code === "42P01") {
    return "DATABASE_MIGRATION_MISSING";
  }
  if (code === "23505") {
    return "CODE_ALREADY_IN_USE";
  }
  if (code === "23514") {
    return "INVALID_INPUT";
  }
  return fallback;
}

export async function insertWithOptionalUpload<R extends { success: boolean }>(
  file: File | null | undefined,
  dependencies: {
    upload: (file: File) => Promise<string>;
    persist: (photoUrl: string | null) => Promise<R>;
    remove: (photoUrl: string) => Promise<void>;
  }
): Promise<R | { success: false; error: "UPLOAD_FAILED" | "PRIVATE_BLOB_NOT_CONFIGURED" | "PUBLIC_BLOB_NOT_CONFIGURED" }> {
  let assetUrl: string | null = null;
  if (file) {
    try {
      assetUrl = await dependencies.upload(file);
    } catch (error) {
      console.error("CREDENTIAL_UPLOAD_FAILED", error);
      const msg = error instanceof Error ? error.message : String(error ?? "");
      if (msg.includes("private blob store not configured")) {
        return { success: false, error: "PRIVATE_BLOB_NOT_CONFIGURED" };
      }
      if (msg.includes("public blob store not configured")) {
        return { success: false, error: "PUBLIC_BLOB_NOT_CONFIGURED" };
      }
      return { success: false, error: "UPLOAD_FAILED" };
    }
  }
  let persisted = false;
  try {
    const result = await dependencies.persist(assetUrl);
    persisted = result.success;
    return result;
  } finally {
    if (assetUrl && !persisted) await dependencies.remove(assetUrl);
  }
}

export async function replaceStoredPhoto<R extends { success: boolean }>(
  currentPhotoUrl: string | null,
  dependencies: {
    upload: () => Promise<string>;
    persist: (photoUrl: string) => Promise<R>;
    remove: (photoUrl: string) => Promise<void>;
  }
): Promise<R> {
  const nextPhotoUrl = await dependencies.upload();
  let persisted = false;
  try {
    const result = await dependencies.persist(nextPhotoUrl);
    persisted = result.success;
    if (persisted && currentPhotoUrl && currentPhotoUrl !== nextPhotoUrl) {
      await dependencies.remove(currentPhotoUrl);
    }
    return result;
  } finally {
    if (!persisted) await dependencies.remove(nextPhotoUrl);
  }
}
