import { NextResponse } from "next/server";
import { db } from "@/lib/db/client";
import { getEnv } from "@/lib/env";

/** Liveness/readiness probe: checks the database and the LiveKit HTTP endpoint. */
export async function GET() {
  const checks: Record<string, "ok" | "error"> = { database: "error", livekit: "error" };
  try {
    await db.$queryRaw`SELECT 1`;
    checks.database = "ok";
  } catch {}
  try {
    const res = await fetch(getEnv().LIVEKIT_URL, { signal: AbortSignal.timeout(3000), cache: "no-store" });
    if (res.ok) checks.livekit = "ok";
  } catch {}
  const healthy = Object.values(checks).every((v) => v === "ok");
  return NextResponse.json({ status: healthy ? "ok" : "degraded", checks }, { status: healthy ? 200 : 503 });
}
