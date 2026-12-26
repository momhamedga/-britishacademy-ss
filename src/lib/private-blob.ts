import { createHmac, timingSafeEqual } from "crypto";

const DEFAULT_TTL_SECONDS = 3600; // 1 hour

export function getPrivateBlobToken(): string {
  const token = process.env.PRIVATE_BLOB_READ_WRITE_TOKEN;
  if (!token) {
    throw new Error("private blob store not configured");
  }
  return token;
}

export function isPrivateVercelBlobUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" && parsed.hostname.endsWith(".private.blob.vercel-storage.com");
  } catch {
    return false;
  }
}

function getSigningSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error("SESSION_SECRET is missing or too short for signing blob URLs.");
  }
  return secret;
}

export function isAllowedVercelBlobUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:") return false;
    return parsed.hostname.endsWith(".blob.vercel-storage.com");
  } catch {
    return false;
  }
}

export function createSignedBlobToken(
  url: string,
  ttlSeconds: number = DEFAULT_TTL_SECONDS
): string {
  if (!isAllowedVercelBlobUrl(url)) {
    throw new Error("Refusing to sign a non-Vercel-Blob URL.");
  }
  const exp = Math.floor(Date.now() / 1000) + Math.max(1, Math.floor(ttlSeconds));
  const payload = Buffer.from(JSON.stringify({ url, exp }), "utf8").toString("base64url");
  const sig = createHmac("sha256", getSigningSecret()).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifySignedBlobToken(
  token: string,
  nowSeconds: number = Math.floor(Date.now() / 1000)
): { url: string } | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  if (!payload || !sig) return null;

  let expectedSig: string;
  try {
    expectedSig = createHmac("sha256", getSigningSecret()).update(payload).digest("base64url");
  } catch {
    return null;
  }

  const providedBuf = Buffer.from(sig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (providedBuf.length !== expectedBuf.length) return null;
  if (!timingSafeEqual(providedBuf, expectedBuf)) return null;

  try {
    const decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      url?: unknown;
      exp?: unknown;
    };
    if (typeof decoded.url !== "string" || typeof decoded.exp !== "number") return null;
    if (decoded.exp < nowSeconds) return null;
    if (!isAllowedVercelBlobUrl(decoded.url)) return null;
    return { url: decoded.url };
  } catch {
    return null;
  }
}

export function buildSignedBlobUrl(
  url: string | null | undefined,
  ttlSeconds: number = DEFAULT_TTL_SECONDS
): string | null {
  if (!url) return null;
  if (!isAllowedVercelBlobUrl(url)) return null;
  try {
    const token = createSignedBlobToken(url, ttlSeconds);
    return `/api/credentials/file?token=${encodeURIComponent(token)}`;
  } catch {
    return null;
  }
}
