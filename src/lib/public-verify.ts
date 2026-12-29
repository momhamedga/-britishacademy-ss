export interface VerificationLockoutRecord {
  wrong_count: number;
  window_started_at: string | Date;
  blocked_until: string | Date | null;
}

export interface LockoutEvaluation {
  blocked: boolean;
  retryAfterSeconds: number;
}

export const VERIFICATION_WINDOW_MS = 15 * 60 * 1000;
export const VERIFICATION_SHORT_THRESHOLD = 3;
export const VERIFICATION_SHORT_BLOCK_MS = 5 * 60 * 1000;
export const VERIFICATION_LONG_THRESHOLD = 6; // > 5 wrong attempts
export const VERIFICATION_LONG_BLOCK_MS = 60 * 60 * 1000;

export function evaluateLockoutState(
  record: VerificationLockoutRecord | null,
  nowMs = Date.now(),
  isAdmin = false
): LockoutEvaluation {
  if (isAdmin || !record || !record.blocked_until) {
    return { blocked: false, retryAfterSeconds: 0 };
  }
  const blockedUntilMs = new Date(record.blocked_until).getTime();
  if (!Number.isFinite(blockedUntilMs) || blockedUntilMs <= nowMs) {
    return { blocked: false, retryAfterSeconds: 0 };
  }
  return {
    blocked: true,
    retryAfterSeconds: Math.max(1, Math.ceil((blockedUntilMs - nowMs) / 1000)),
  };
}

export function nextLockoutAfterWrongAttempt(
  record: VerificationLockoutRecord | null,
  nowMs = Date.now()
) {
  const windowStartMs = record ? new Date(record.window_started_at).getTime() : 0;
  const withinWindow = record && Number.isFinite(windowStartMs) && nowMs - windowStartMs < VERIFICATION_WINDOW_MS;
  const wrongCount = withinWindow ? record.wrong_count + 1 : 1;
  const windowStartedAt = withinWindow
    ? new Date(windowStartMs).toISOString()
    : new Date(nowMs).toISOString();

  let blockedUntil: string | null = null;
  if (wrongCount >= VERIFICATION_LONG_THRESHOLD) {
    blockedUntil = new Date(nowMs + VERIFICATION_LONG_BLOCK_MS).toISOString();
  } else if (wrongCount >= VERIFICATION_SHORT_THRESHOLD) {
    blockedUntil = new Date(nowMs + VERIFICATION_SHORT_BLOCK_MS).toISOString();
  }

  return {
    wrong_count: wrongCount,
    window_started_at: windowStartedAt,
    blocked_until: blockedUntil,
  };
}

export type VerifyLookupType = "all" | "certificate" | "membership-card";

export interface PublicCertificateRow {
  certificate_code: string;
  holder_name: string | null;
  course_name: string | null;
  holder_institution: string | null;
  trainer_name: string | null;
  hours: number | string | null;
  result: string | null;
  location: string | null;
  certificate_url?: string | null;
  issued_at: string | null;
  revoked_at: string | null;
  revoked_reason: string | null;
  archived_at: string | null;
}

export interface PublicCardRow {
  card_code: string;
  holder_name: string | null;
  holder_institution: string | null;
  programme?: string | null;
  photo_url: string | null;
  member_since: string | null;
  validity_end: string | null;
  issued_at: string | null;
  revoked_at: string | null;
  revoked_reason: string | null;
  archived_at: string | null;
}

export type PublicVerifyOutcome =
  | { outcome: "empty" }
  | { outcome: "locked_out"; retryAfterSeconds: number; message: string }
  | { outcome: "not_found"; code: string; message: string }
  | { outcome: "archived"; code: string; message: string }
  | {
      outcome: "valid" | "revoked";
      kind: "certificate";
      code: string;
      holderName: string;
      courseName: string;
      institution: string | null;
      trainerName: string | null;
      hours: number | string | null;
      result: string | null;
      location: string | null;
      certificateUrl?: string | null;
      issuedAt: string | null;
      revokedAt: string | null;
      revokedReason: string | null;
    }
  | {
      outcome: "valid" | "revoked";
      kind: "membership-card";
      code: string;
      holderName: string;
      programme: string;
      institution: string | null;
      photoUrl: string | null;
      licenceNumber: string;
      memberSince: string | null;
      validUntil: string | null;
      issuedAt: string | null;
      revokedAt: string | null;
      revokedReason: string | null;
    };

export interface PublicVerifyDependencies {
  isAdmin: () => Promise<boolean>;
  getLockout: () => Promise<VerificationLockoutRecord | null>;
  saveLockout: (next: {
    wrong_count: number;
    window_started_at: string;
    blocked_until: string | null;
  }) => Promise<void>;
  findCertificate: (normalizedCode: string) => Promise<PublicCertificateRow | null>;
  findCard: (normalizedCode: string) => Promise<PublicCardRow | null>;
  logLookup: (entry: {
    codeNormalized: string;
    lookupType: VerifyLookupType;
    outcome: "valid" | "revoked" | "archived" | "not_found" | "locked_out";
  }) => Promise<void>;
  nowMs?: number;
}

export function normalizeVerifyType(raw: string | undefined): VerifyLookupType {
  if (raw === "certificate") return "certificate";
  if (raw === "membership-card" || raw === "card") return "membership-card";
  return "all";
}

export function normalizeVerifyCode(raw: string | undefined): string {
  return (raw ?? "").trim().toUpperCase();
}

export async function executePublicVerifyLookup(
  rawCode: string | undefined,
  rawType: string | undefined,
  deps: PublicVerifyDependencies
): Promise<PublicVerifyOutcome> {
  const code = normalizeVerifyCode(rawCode);
  const lookupType = normalizeVerifyType(rawType);
  if (!code) return { outcome: "empty" };

  const nowMs = deps.nowMs ?? Date.now();
  const isAdmin = await deps.isAdmin();

  if (!isAdmin) {
    const lockout = await deps.getLockout();
    const state = evaluateLockoutState(lockout, nowMs, false);
    if (state.blocked) {
      await deps.logLookup({ codeNormalized: code, lookupType, outcome: "locked_out" });
      const mins = Math.max(1, Math.ceil(state.retryAfterSeconds / 60));
      return {
        outcome: "locked_out",
        retryAfterSeconds: state.retryAfterSeconds,
        message: `Too many invalid attempts. Verification is temporarily locked. Please try again in about ${mins} minute${mins === 1 ? "" : "s"}.`,
      };
    }
  }

  if (lookupType === "all" || lookupType === "certificate") {
    const cert = await deps.findCertificate(code);
    if (cert && cert.holder_name && cert.holder_name.trim().length > 0) {
      if (cert.archived_at) {
        await deps.logLookup({ codeNormalized: code, lookupType, outcome: "archived" });
        return {
          outcome: "archived",
          code: cert.certificate_code,
          message: "This credential is archived and is not currently valid.",
        };
      }
      const outcome = cert.revoked_at ? "revoked" : "valid";
      await deps.logLookup({ codeNormalized: code, lookupType, outcome });
      return {
        outcome,
        kind: "certificate",
        code: cert.certificate_code,
        holderName: cert.holder_name,
        courseName: cert.course_name || "Certificate",
        institution: cert.holder_institution,
        trainerName: cert.trainer_name,
        hours: cert.hours,
        result: cert.result,
        location: cert.location,
        certificateUrl: cert.certificate_url ?? null,
        issuedAt: cert.issued_at,
        revokedAt: cert.revoked_at,
        revokedReason: cert.revoked_reason,
      };
    }
  }

  if (lookupType === "all" || lookupType === "membership-card") {
    const card = await deps.findCard(code);
    if (card && card.holder_name && card.holder_name.trim().length > 0) {
      if (card.archived_at) {
        await deps.logLookup({ codeNormalized: code, lookupType, outcome: "archived" });
        return {
          outcome: "archived",
          code: card.card_code,
          message: "This credential is archived and is not currently valid.",
        };
      }
      const outcome = card.revoked_at ? "revoked" : "valid";
      await deps.logLookup({ codeNormalized: code, lookupType, outcome });
      return {
        outcome,
        kind: "membership-card",
        code: card.card_code,
        holderName: card.holder_name,
        programme: card.programme?.trim() || "Membership Card",
        institution: card.holder_institution,
        photoUrl: card.photo_url,
        licenceNumber: card.card_code,
        memberSince: card.member_since,
        validUntil: card.validity_end,
        issuedAt: card.issued_at,
        revokedAt: card.revoked_at,
        revokedReason: card.revoked_reason,
      };
    }
  }

  if (!isAdmin) {
    const current = await deps.getLockout();
    const next = nextLockoutAfterWrongAttempt(current, nowMs);
    await deps.saveLockout(next);
  }
  await deps.logLookup({ codeNormalized: code, lookupType, outcome: "not_found" });
  return {
    outcome: "not_found",
    code,
    message: "Credential not found.",
  };
}
