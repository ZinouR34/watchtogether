/**
 * Only allow same-site relative redirect targets ("/dashboard", "/join/abc?x=1").
 * Rejects absolute URLs, protocol-relative ("//evil.com") and backslash tricks,
 * preventing open redirects through ?callbackUrl=.
 */
export function safeCallbackUrl(value: string | string[] | null | undefined, fallback = "/dashboard"): string {
  const raw = Array.isArray(value) ? value[0] : value;
  if (!raw || typeof raw !== "string") return fallback;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return fallback;
  if (/[\u0000-\u001F]/.test(raw)) return fallback;
  if (raw.startsWith("/login") || raw.startsWith("/register") || raw.startsWith("/api/")) return fallback;
  return raw;
}
