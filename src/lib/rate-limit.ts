import "server-only";
import { db } from "@/lib/db/client";
import { AppError } from "@/lib/errors";

export type RateLimitResult = {
  success: boolean;
  count: number;
  limit: number;
  resetAt: Date;
};

/**
 * Fixed-window rate limiter backed by PostgreSQL, so limits hold across
 * multiple app instances. One atomic UPSERT per check.
 */
export async function rateLimit(key: string, limit: number, windowMs: number): Promise<RateLimitResult> {
  const now = new Date();
  const windowEnd = new Date(now.getTime() + windowMs);
  const rows = await db.$queryRaw<Array<{ count: number; resetAt: Date }>>`
    INSERT INTO "RateLimitBucket" ("key", "count", "resetAt")
    VALUES (${key.slice(0, 200)}, 1, ${windowEnd})
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN "RateLimitBucket"."resetAt" <= ${now} THEN 1 ELSE "RateLimitBucket"."count" + 1 END,
      "resetAt" = CASE WHEN "RateLimitBucket"."resetAt" <= ${now} THEN ${windowEnd} ELSE "RateLimitBucket"."resetAt" END
    RETURNING "count", "resetAt"
  `;
  const row = rows[0];
  return { success: row.count <= limit, count: row.count, limit, resetAt: row.resetAt };
}

/** Throws RATE_LIMITED (HTTP 429) when the limit is exceeded. */
export async function enforceRateLimit(key: string, limit: number, windowMs: number): Promise<void> {
  const result = await rateLimit(key, limit, windowMs);
  if (!result.success) {
    const retryAfter = Math.max(1, Math.ceil((result.resetAt.getTime() - Date.now()) / 1000));
    throw new AppError("RATE_LIMITED", { details: { retryAfter } });
  }
}

/** Centralised limits so they are easy to audit and tune. */
export const LIMITS = {
  loginPerEmail: { limit: 10, windowMs: 15 * 60_000 },
  loginPerIp: { limit: 50, windowMs: 15 * 60_000 },
  registerPerIp: { limit: 10, windowMs: 60 * 60_000 },
  accountUpdatePerUser: { limit: 20, windowMs: 15 * 60_000 },
  friendRequestPerUser: { limit: 30, windowMs: 10 * 60_000 },
  groupCreatePerUser: { limit: 10, windowMs: 60 * 60_000 },
  groupActionPerUser: { limit: 60, windowMs: 60_000 },
  invitePerUser: { limit: 40, windowMs: 10 * 60_000 },
  messagePerUserChannel: { limit: 8, windowMs: 10_000 },
  voiceTokenPerUser: { limit: 30, windowMs: 60_000 },
  voiceStatePerUser: { limit: 120, windowMs: 60_000 },
} as const;
