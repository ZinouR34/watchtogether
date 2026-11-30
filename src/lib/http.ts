import "server-only";
import { getEnv } from "@/lib/env";

/**
 * Best-effort client IP, or null when it cannot be determined safely.
 * Forwarding headers are only honoured when TRUST_PROXY=true, because otherwise
 * any client could spoof them to dodge IP rate limits. Callers skip IP-based
 * limits when this returns null (per-account limits still apply).
 */
export function getClientIp(headers: Headers): string | null {
  if (!getEnv().TRUST_PROXY) return null;
  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 64);
  const first = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return first ? first.slice(0, 64) : null;
}

/** Origin of the public app URL (used for CSRF origin checks and invite links). */
export function getAppOrigin(): string {
  return new URL(getEnv().APP_URL).origin;
}

export function buildInviteUrl(inviteCode: string): string {
  return `${getAppOrigin()}/join/${inviteCode}`;
}
