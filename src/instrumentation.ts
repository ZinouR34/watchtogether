/**
 * Starts the in-process room cleanup scheduler on Node.js servers.
 * Set ROOM_CLEANUP_INTERVAL_MS=0 to disable it (e.g. when using an external cron
 * that calls POST /api/cron/cleanup instead).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const interval = Number(process.env.ROOM_CLEANUP_INTERVAL_MS ?? 300_000);
  if (!Number.isFinite(interval) || interval <= 0) return;
  const { startCleanupScheduler } = await import("./lib/services/scheduler");
  startCleanupScheduler(interval);
}
