import { cleanupRooms } from "./cleanup";

const globalForScheduler = globalThis as unknown as { __wtCleanupTimer?: NodeJS.Timeout };

/** Idempotent: survives dev hot-reloads without stacking intervals. */
export function startCleanupScheduler(intervalMs: number) {
  if (globalForScheduler.__wtCleanupTimer) return;
  const run = async () => {
    try {
      const result = await cleanupRooms();
      if (result.expired || result.purged) console.info("[cleanup]", result);
    } catch (error) {
      console.error("[cleanup] failed", error);
    }
  };
  globalForScheduler.__wtCleanupTimer = setInterval(run, intervalMs);
  globalForScheduler.__wtCleanupTimer.unref?.();
  setTimeout(run, 10_000).unref?.();
}
