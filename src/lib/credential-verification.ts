export interface CredentialVerificationRecord {
  certificate_code?: string;
  card_code?: string;
  issued_at: string | Date;
  revoked_at: string | Date | null;
  archived_at?: string | Date | null;
  course_name?: string | null;
  course_title?: string | null;
  certificate_url?: string | null;
  card_url?: string | null;
  holder_institution?: string | null;
  trainer_name?: string | null;
  hours?: number | string | null;
  result?: string | null;
  location?: string | null;
  signature_name?: string | null;
  member_since?: string | Date | null;
  photo_url?: string | null;
  validity_end?: string | Date | null;
  student_id?: string | null;
  holder_name: string | null;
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
  if (certificate && hasValidHolder(certificate) && !certificate.archived_at) {
    return createVerifiedCredential("certificate", certificate);
  }

  const card = await dependencies.findMembershipCard(code);
  if (card && hasValidHolder(card) && !card.archived_at) {
    return createVerifiedCredential("membership-card", card);
  }

  await dependencies.recordFailure();
  return { success: false as const, kind: "invalid" as const, message: "Invalid Code" };
}

function hasValidHolder(
  record: CredentialVerificationRecord
): record is CredentialVerificationRecord & { holder_name: string } {
  return typeof record.holder_name === "string" && record.holder_name.trim().length > 0;
}

export function createVerifiedCredential(
  kind: "certificate" | "membership-card",
  row: CredentialVerificationRecord & { holder_name: string },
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
    holderInstitution: row.holder_institution ?? null,
    purpose: kind === "certificate"
      ? row.course_name || row.course_title || "Certificate"
      : "Membership Card",
    trainerName: kind === "certificate" ? row.trainer_name ?? null : null,
    hours: kind === "certificate" ? row.hours ?? null : null,
    result: kind === "certificate" ? row.result ?? null : null,
    location: kind === "certificate" ? row.location ?? null : null,
    certificateNumber: row.certificate_code ?? row.card_code ?? null,
    signatureName: kind === "certificate" ? row.signature_name ?? null : null,
    memberSince: kind === "membership-card" ? row.member_since ?? null : null,
    issuedAt: row.issued_at,
    expiry: kind === "membership-card" ? row.validity_end ?? null : null,
    validity: revoked ? "Revoked" : expired ? "Expired" : "Valid",
    code: kind === "certificate" ? row.certificate_code : row.card_code,
    assetUrl,
    photoUrl: kind === "membership-card" ? row.photo_url ?? null : null,
  };
}
