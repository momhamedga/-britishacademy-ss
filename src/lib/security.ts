export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function getSafeRedirectPath(raw: string | null | undefined): string {
  if (!raw || typeof raw !== "string") return "/";

  const path = raw.trim();
  let decodedPath = path;
  try {
    decodedPath = decodeURIComponent(path);
  } catch {
    return "/";
  }

  if (
    !decodedPath.startsWith("/") ||
    decodedPath.startsWith("//") ||
    decodedPath.includes("\\") ||
    decodedPath.includes("://") ||
    /^[a-z][a-z0-9+.-]*:/i.test(decodedPath) ||
    /[\u0000-\u001f\u007f]/.test(decodedPath)
  ) {
    return "/";
  }

  try {
    const parsed = new URL(decodedPath, "https://local.invalid");
    if (parsed.origin !== "https://local.invalid") return "/";
  } catch {
    return "/";
  }

  return decodedPath;
}

const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
]);

const YOUTU_BE_HOSTS = new Set(["youtu.be", "www.youtu.be"]);
const VIMEO_HOSTS = new Set(["player.vimeo.com", "vimeo.com", "www.vimeo.com"]);

const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{6,32}$/;
const YOUTUBE_EMBED_PATH_RE = /^\/embed\/([A-Za-z0-9_-]{6,32})$/;
const PLAYER_VIMEO_PATH_RE = /^\/video\/(\d{4,20})$/;
const VIMEO_PATH_RE = /^\/(\d{4,20})$/;
const VIMEO_HASH_RE = /^[A-Za-z0-9_-]{4,64}$/;
const IFRAME_SRC_RE = /<iframe\b[^>]*?\s+src\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i;

function extractCandidateUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (trimmed.includes("<") || trimmed.includes(">")) {
    const match = IFRAME_SRC_RE.exec(trimmed);
    const src = match?.[1] ?? match?.[2] ?? match?.[3];
    if (!src) return null;
    return src.replace(/&amp;/gi, "&").trim();
  }

  return trimmed;
}

/**
 * Validates and normalizes a video URL (or legacy <iframe> snippet's src)
 * against a strict allowlist at render time.
 *
 * Accepted forms:
 * - https://youtu.be/ID
 * - https://youtube.com/watch?v=ID (and www. / m.)
 * - https://youtube.com/embed/ID and https://youtube-nocookie.com/embed/ID
 * - https://player.vimeo.com/video/ID (optional ?h=hash)
 * - https://vimeo.com/ID (optional ?h=hash)
 *
 * Raw HTML is never rendered. Anything outside the allowlist returns null.
 */
export function getSafeVideoEmbedUrl(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== "string") return null;

  const candidate = extractCandidateUrl(raw);
  if (!candidate || candidate.includes("<") || candidate.includes(">")) return null;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password) return null;

  const host = parsed.hostname.toLowerCase();
  const path = parsed.pathname.replace(/\/+$/, "");

  if (YOUTU_BE_HOSTS.has(host)) {
    const id = path.slice(1);
    if (!YOUTUBE_ID_RE.test(id)) return null;
    return `https://www.youtube.com/embed/${id}`;
  }

  if (YOUTUBE_HOSTS.has(host)) {
    const canonicalHost = host.includes("youtube-nocookie.com")
      ? "www.youtube-nocookie.com"
      : "www.youtube.com";

    const embedMatch = YOUTUBE_EMBED_PATH_RE.exec(path);
    if (embedMatch) {
      return `https://${canonicalHost}/embed/${embedMatch[1]}`;
    }

    if (path === "/watch") {
      const videoId = parsed.searchParams.get("v") ?? "";
      if (!YOUTUBE_ID_RE.test(videoId)) return null;
      return `https://${canonicalHost}/embed/${videoId}`;
    }

    return null;
  }

  if (VIMEO_HOSTS.has(host)) {
    const match =
      host === "player.vimeo.com"
        ? PLAYER_VIMEO_PATH_RE.exec(path)
        : PLAYER_VIMEO_PATH_RE.exec(path) || VIMEO_PATH_RE.exec(path);
    if (!match) return null;

    const hash = parsed.searchParams.get("h");
    if (hash && VIMEO_HASH_RE.test(hash)) {
      return `https://player.vimeo.com/video/${match[1]}?h=${encodeURIComponent(hash)}`;
    }

    return `https://player.vimeo.com/video/${match[1]}`;
  }

  return null;
}
