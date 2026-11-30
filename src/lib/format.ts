const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

/** "in 3 hours", "2 days ago" — coarse relative time for room lifetimes. */
export function formatRelative(date: Date | string, now = new Date()): string {
  const target = typeof date === "string" ? new Date(date) : date;
  const diffSeconds = Math.round((target.getTime() - now.getTime()) / 1000);
  const abs = Math.abs(diffSeconds);
  if (abs < 60) return relative.format(diffSeconds, "second");
  if (abs < 3600) return relative.format(Math.round(diffSeconds / 60), "minute");
  if (abs < 86_400) return relative.format(Math.round(diffSeconds / 3600), "hour");
  return relative.format(Math.round(diffSeconds / 86_400), "day");
}

export function formatDate(date: Date | string): string {
  return new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(typeof date === "string" ? new Date(date) : date);
}

export function formatClock(date: Date | string): string {
  return new Intl.DateTimeFormat("en", { hour: "2-digit", minute: "2-digit" }).format(
    typeof date === "string" ? new Date(date) : date,
  );
}
