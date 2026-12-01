/**
 * Only allow same-site relative redirect targets ("/app", "/app/<group>/<channel>").
 * Rejects absolute URLs, protocol-relative ("//evil.com") and backslash tricks,
 * preventing open redirects through ?callbackUrl=.
 */
export function safeCallbackUrl(value: string | string[] | null | undefined, fallback = "/app"): string {
  const raw = Array.isArray(value) ? value[0] : value;
  if (!raw || typeof raw !== "string") return fallback;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return fallback;
  if (/[\u0000-\u001F]/.test(raw)) return fallback;
  if (raw.startsWith("/login") || raw.startsWith("/register") || raw.startsWith("/api/")) return fallback;
  return raw;
}
