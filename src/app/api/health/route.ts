import { NextResponse } from "next/server";
import { db } from "@/lib/db/client";
import { getEnv } from "@/lib/env";

/** Liveness/readiness probe: checks the database and the media server. */
export async function GET() {
  const checks: Record<string, "ok" | "error"> = { database: "error", media: "error" };
  try {
    await db.$queryRaw`SELECT 1`;
    checks.database = "ok";
  } catch {}
  try {
    const res = await fetch(new URL("/health", getEnv().MEDIA_API_URL), { signal: AbortSignal.timeout(3000), cache: "no-store" });
    if (res.ok) checks.media = "ok";
  } catch {}
  const healthy = Object.values(checks).every((v) => v === "ok");
  return NextResponse.json({ status: healthy ? "ok" : "degraded", checks }, { status: healthy ? 200 : 503 });
}
