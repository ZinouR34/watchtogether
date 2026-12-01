import "server-only";
import { db } from "@/lib/db/client";

export type CleanupResult = { rateLimitBuckets: number; staleInvites: number };

/** Unanswered group invitations expire after this many days. */
export const INVITE_TTL_DAYS = 30;

/**
 * Housekeeping, safe to run concurrently from several instances:
 *  1. stale rate-limit buckets are dropped;
 *  2. group invitations nobody answered for a month are withdrawn.
 */
export async function runCleanup(now = new Date()): Promise<CleanupResult> {
  const { count: rateLimitBuckets } = await db.rateLimitBucket.deleteMany({
    where: { resetAt: { lt: new Date(now.getTime() - 60 * 60 * 1000) } },
  });
  const { count: staleInvites } = await db.groupInvite.deleteMany({
    where: { createdAt: { lt: new Date(now.getTime() - INVITE_TTL_DAYS * 24 * 60 * 60 * 1000) } },
  });
  return { rateLimitBuckets, staleInvites };
}
