import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { requireApiUser } from "@/lib/auth/session";
import { signOutEverywhere } from "@/lib/services/users";

/** "Sign out everywhere": invalidates every session token for this user. */
export const DELETE = apiRoute(async () => {
  const user = await requireApiUser();
  await signOutEverywhere(user.id);
  return NextResponse.json({ ok: true });
});
