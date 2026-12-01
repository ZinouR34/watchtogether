import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { runCleanup } from "@/lib/services/cleanup";

function authorized(header: string | null, secret: string | undefined): boolean {
  if (!secret || !header?.startsWith("Bearer ")) return false;
  const provided = Buffer.from(header.slice(7));
  const expected = Buffer.from(secret);
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

/** Trigger housekeeping from an external scheduler (header: Authorization: Bearer $CRON_SECRET). */
export async function POST(request: Request) {
  if (!authorized(request.headers.get("authorization"), getEnv().CRON_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  return NextResponse.json(await runCleanup());
}
