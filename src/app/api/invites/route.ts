import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { requireApiUser } from "@/lib/auth/session";
import { listInvites } from "@/lib/services/invites";

export const GET = apiRoute(async () => {
  const user = await requireApiUser();
  return NextResponse.json({ invites: await listInvites(user.id) });
});
