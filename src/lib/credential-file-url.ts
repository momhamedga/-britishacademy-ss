/**
 * Client-safe helper for building admin-authenticated proxy URLs
 * for Vercel Blob files. Never imports Node crypto.
 */
export function isVercelBlobUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:") return false;
    return parsed.hostname.endsWith(".blob.vercel-storage.com");
  } catch {
    return false;
  }
}

export function toAdminCredentialFileUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (!isVercelBlobUrl(url)) return url;
  return `/api/credentials/file?url=${encodeURIComponent(url)}`;
}
