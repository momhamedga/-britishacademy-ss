export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
]);

const VIMEO_HOSTS = new Set(["player.vimeo.com", "vimeo.com", "www.vimeo.com"]);

const YOUTUBE_EMBED_PATH_RE = /^\/embed\/([A-Za-z0-9_-]{6,32})$/;
const PLAYER_VIMEO_PATH_RE = /^\/video\/(\d{4,20})$/;
const VIMEO_PATH_RE = /^\/(\d{4,20})$/;

/**
 * Validates and normalizes a video embed URL against a strict allowlist.
 * Only HTTPS embed URLs on youtube.com, youtube-nocookie.com, or vimeo.com
 * are accepted. Raw HTML/iframe strings and all other hosts/schemes are rejected.
 */
export function getSafeVideoEmbedUrl(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== "string") return null;

  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes("<") || trimmed.includes(">")) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password) return null;

  const host = parsed.hostname.toLowerCase();
  const path = parsed.pathname.replace(/\/+$/, "");

  if (YOUTUBE_HOSTS.has(host)) {
    const match = YOUTUBE_EMBED_PATH_RE.exec(path);
    if (!match) return null;
    const canonicalHost = host.includes("youtube-nocookie.com")
      ? "www.youtube-nocookie.com"
      : "www.youtube.com";
    return `https://${canonicalHost}/embed/${match[1]}`;
  }

  if (VIMEO_HOSTS.has(host)) {
    const match =
      host === "player.vimeo.com"
        ? PLAYER_VIMEO_PATH_RE.exec(path)
        : PLAYER_VIMEO_PATH_RE.exec(path) || VIMEO_PATH_RE.exec(path);
    if (!match) return null;
    return `https://player.vimeo.com/video/${match[1]}`;
  }

  return null;
}
