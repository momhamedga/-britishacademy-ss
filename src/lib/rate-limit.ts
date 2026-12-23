export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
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
