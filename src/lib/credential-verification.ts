export interface CredentialVerificationRecord {
  certificate_code?: string;
  card_code?: string;
  issued_at: string | Date;
  revoked_at: string | Date | null;
  course_name?: string | null;
  course_title?: string | null;
  certificate_url?: string | null;
  card_url?: string | null;
  validity_end?: string | Date | null;
  holder_name: string;
}

export interface CredentialVerificationDependencies {
  peekLimit: () => Promise<{ allowed: boolean; retryAfterSeconds: number }>;
  recordFailure: () => Promise<unknown>;
  findCertificate: (code: string) => Promise<CredentialVerificationRecord | null>;
  findMembershipCard: (code: string) => Promise<CredentialVerificationRecord | null>;
}

export async function executeCredentialVerification(
  code: string,
  dependencies: CredentialVerificationDependencies
) {
  const rateLimit = await dependencies.peekLimit();
  if (!rateLimit.allowed) {
    return {
      success: false as const,
      kind: "rate-limited" as const,
      message: `Too many attempts. Please try again in ${rateLimit.retryAfterSeconds} seconds.`,
    };
  }

  const certificate = await dependencies.findCertificate(code);
  if (certificate) return createVerifiedCredential("certificate", certificate);

  const card = await dependencies.findMembershipCard(code);
  if (card) return createVerifiedCredential("membership-card", card);

  await dependencies.recordFailure();
  return { success: false as const, kind: "invalid" as const, message: "Invalid Code" };
}

export function createVerifiedCredential(
  kind: "certificate" | "membership-card",
  row: CredentialVerificationRecord,
  now = Date.now()
) {
  const revoked = Boolean(row.revoked_at);
  const expired = kind === "membership-card" && row.validity_end
    ? new Date(`${String(row.validity_end).slice(0, 10)}T23:59:59Z`).getTime() < now
    : false;
  const assetUrl = revoked
    ? null
    : kind === "certificate"
      ? row.certificate_url ?? null
      : row.card_url ?? null;

  return {
    success: true as const,
    kind,
    revoked,
    holderName: row.holder_name,
    purpose: kind === "certificate"
      ? row.course_name || row.course_title || "Certificate"
      : "Membership Card",
    issuedAt: row.issued_at,
    validity: revoked ? "Revoked" : expired ? "Expired" : "Valid",
    code: kind === "certificate" ? row.certificate_code : row.card_code,
    assetUrl,
  };
}
