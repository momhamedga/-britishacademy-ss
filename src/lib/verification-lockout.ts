export const VERIFICATION_WINDOW_MS = 15 * 60 * 1000;
export const VERIFICATION_SHORT_THRESHOLD = 3;
export const VERIFICATION_SHORT_BLOCK_MS = 5 * 60 * 1000;
export const VERIFICATION_LONG_THRESHOLD = 6; // > 5 wrong attempts
export const VERIFICATION_LONG_BLOCK_MS = 60 * 60 * 1000;

export interface VerificationLockoutRecord {
  wrong_count: number;
  window_started_at: string | Date;
  blocked_until: string | Date | null;
}

export interface LockoutEvaluation {
  blocked: boolean;
  retryAfterSeconds: number;
}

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
): {
  wrong_count: number;
  window_started_at: string;
  blocked_until: string | null;
} {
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
