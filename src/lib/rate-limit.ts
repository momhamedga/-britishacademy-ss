export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

type DatabaseLimitState = { count: number; resetAt: number };
type DatabaseLimitOperation = (
  operation: "check" | "peek",
  key: string,
  windowMs: number
) => Promise<DatabaseLimitState | null>;

async function runDatabaseLimitOperation(
  operation: "check" | "peek",
  key: string,
  windowMs: number
): Promise<DatabaseLimitState | null> {
  const { sql } = await import("@/lib/db");
  if (operation === "check") {
    const rows = await sql`
      INSERT INTO public.rate_limit_buckets (bucket_key, bucket_count, reset_at)
      VALUES (${key}, 1, NOW() + (${windowMs} * interval '1 millisecond'))
      ON CONFLICT (bucket_key) DO UPDATE
      SET bucket_count = CASE
            WHEN public.rate_limit_buckets.reset_at <= NOW() THEN 1
            ELSE public.rate_limit_buckets.bucket_count + 1
          END,
          reset_at = CASE
            WHEN public.rate_limit_buckets.reset_at <= NOW()
            THEN NOW() + (${windowMs} * interval '1 millisecond')
            ELSE public.rate_limit_buckets.reset_at
          END
      RETURNING bucket_count, reset_at
    `;
    if (rows.length === 0) throw new Error("RATE_LIMIT_UPSERT_RETURNED_NO_ROWS");
    return {
      count: Number(rows[0].bucket_count),
      resetAt: new Date(rows[0].reset_at).getTime(),
    };
  }

  const rows = await sql`
    SELECT bucket_count, reset_at
    FROM public.rate_limit_buckets
    WHERE bucket_key = ${key}
      AND reset_at > NOW()
    LIMIT 1
  `;
  if (rows.length === 0) return null;
  return {
    count: Number(rows[0].bucket_count),
    resetAt: new Date(rows[0].reset_at).getTime(),
  };
}

export async function checkDatabaseRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  databaseOperation: DatabaseLimitOperation = runDatabaseLimitOperation
): Promise<RateLimitResult> {
  try {
    const state = await databaseOperation("check", key, windowMs);
    const count = state?.count ?? 1;
    const resetAt = state?.resetAt ?? Date.now() + windowMs;
    return {
      allowed: count <= limit,
      remaining: Math.max(0, limit - count),
      retryAfterSeconds: Math.max(1, Math.ceil((resetAt - Date.now()) / 1000)),
    };
  } catch {
    return checkRateLimit(key, limit, windowMs);
  }
}

export async function peekDatabaseRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  databaseOperation: DatabaseLimitOperation = runDatabaseLimitOperation
): Promise<RateLimitResult> {
  try {
    const state = await databaseOperation("peek", key, windowMs);
    if (!state) {
      return { allowed: true, remaining: limit, retryAfterSeconds: Math.ceil(windowMs / 1000) };
    }
    return {
      allowed: state.count < limit,
      remaining: Math.max(0, limit - state.count),
      retryAfterSeconds: Math.max(1, Math.ceil((state.resetAt - Date.now()) / 1000)),
    };
  } catch {
    return peekRateLimit(key, limit, windowMs);
  }
}

export async function recordDatabaseRateLimitFailure(
  key: string,
  limit: number,
  windowMs: number,
  databaseOperation: DatabaseLimitOperation = runDatabaseLimitOperation
): Promise<RateLimitResult> {
  try {
    const state = await databaseOperation("check", key, windowMs);
    const count = state?.count ?? 1;
    const resetAt = state?.resetAt ?? Date.now() + windowMs;
    return {
      allowed: count < limit,
      remaining: Math.max(0, limit - count),
      retryAfterSeconds: Math.max(1, Math.ceil((resetAt - Date.now()) / 1000)),
    };
  } catch {
    return recordRateLimitFailure(key, limit, windowMs);
  }
}

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();
const DEFAULT_MAX_BUCKETS = 1000;

function ensureCapacity(now: number, maxBuckets: number): void {
  if (buckets.size < maxBuckets) return;

  for (const [key, bucket] of buckets) {
    if (now >= bucket.resetAt) {
      buckets.delete(key);
    }
  }

  while (buckets.size >= maxBuckets) {
    const oldestKey = buckets.keys().next().value;
    if (oldestKey === undefined) break;
    buckets.delete(oldestKey);
  }
}

/**
 * Checks whether a key is currently rate-limited without incrementing its count.
 */
export function peekRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  now: number = Date.now()
): RateLimitResult {
  const existing = buckets.get(key);
  if (!existing || now >= existing.resetAt) {
    return {
      allowed: true,
      remaining: limit,
      retryAfterSeconds: Math.ceil(windowMs / 1000),
    };
  }

  if (existing.count >= limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }

  return {
    allowed: true,
    remaining: Math.max(0, limit - existing.count),
    retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
  };
}

/**
 * Records a single failed attempt against a key using a fixed window.
 */
export function recordRateLimitFailure(
  key: string,
  limit: number,
  windowMs: number,
  now: number = Date.now(),
  maxBuckets: number = DEFAULT_MAX_BUCKETS
): RateLimitResult {
  const existing = buckets.get(key);
  if (!existing || now >= existing.resetAt) {
    buckets.delete(key);
    ensureCapacity(now, maxBuckets);
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return {
      allowed: limit > 1,
      remaining: Math.max(0, limit - 1),
      retryAfterSeconds: Math.ceil(windowMs / 1000),
    };
  }

  existing.count += 1;
  return {
    allowed: existing.count < limit,
    remaining: Math.max(0, limit - existing.count),
    retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
  };
}

/**
 * Simple fixed-window in-memory rate limiter (zero external dependencies).
 * Counts every call against the limit. For auth endpoints, prefer
 * peekRateLimit + recordRateLimitFailure so successful logins are not counted.
 */
export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  now: number = Date.now(),
  maxBuckets: number = DEFAULT_MAX_BUCKETS
): RateLimitResult {
  const existing = buckets.get(key);
  if (!existing || now >= existing.resetAt) {
    buckets.delete(key);
    ensureCapacity(now, maxBuckets);
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return {
      allowed: true,
      remaining: Math.max(0, limit - 1),
      retryAfterSeconds: Math.ceil(windowMs / 1000),
    };
  }

  if (existing.count >= limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }

  existing.count += 1;
  return {
    allowed: true,
    remaining: Math.max(0, limit - existing.count),
    retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
  };
}

export function getRateLimitBucketCount(): number {
  return buckets.size;
}

export function resetRateLimitStore(): void {
  buckets.clear();
}

/**
 * Extracts a client IP address from request headers.
 * Prefers x-real-ip (typically set by the edge/reverse proxy). Otherwise takes
 * the LAST entry of x-forwarded-for rather than the first (client-spoofable) entry.
 */
export function getClientIpFromHeaders(headerSource: {
  get(name: string): string | null;
}): string {
  const realIp = headerSource.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  const forwarded = headerSource.get("x-forwarded-for");
  if (forwarded) {
    const parts = forwarded
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    if (parts.length > 0) return parts[parts.length - 1];
  }

  return "unknown";
}
