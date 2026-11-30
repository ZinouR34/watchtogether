import "server-only";
import { ROOM_RETENTION_DAYS } from "@/lib/constants";
import { db } from "@/lib/db/client";
import { endMediaRoom } from "./rooms";

export type CleanupResult = { expired: number; purged: number; rateLimitBuckets: number };

/**
 * Housekeeping, safe to run concurrently from several instances:
 *  1. ACTIVE rooms past `expiresAt` → EXPIRED, and their SFU rooms are torn down.
 *  2. Closed/expired rooms older than the retention period are deleted
 *     (participants + chat history cascade).
 *  3. Stale rate-limit buckets are dropped.
 */
export async function cleanupRooms(now = new Date()): Promise<CleanupResult> {
  const due = await db.room.findMany({
    where: { status: "ACTIVE", expiresAt: { lte: now } },
    select: { id: true },
    take: 500,
  });

  let expired = 0;
  for (const { id } of due) {
    const { count } = await db.room.updateMany({ where: { id, status: "ACTIVE" }, data: { status: "EXPIRED" } });
    if (count > 0) {
      expired += 1;
      await endMediaRoom(id, "expired");
    }
  }

  const cutoff = new Date(now.getTime() - ROOM_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  const { count: purged } = await db.room.deleteMany({
    where: {
      status: { not: "ACTIVE" },
      OR: [{ closedAt: { lt: cutoff } }, { closedAt: null, expiresAt: { lt: cutoff } }],
    },
  });

  const { count: rateLimitBuckets } = await db.rateLimitBucket.deleteMany({
    where: { resetAt: { lt: new Date(now.getTime() - 60 * 60 * 1000) } },
  });

  return { expired, purged, rateLimitBuckets };
}
