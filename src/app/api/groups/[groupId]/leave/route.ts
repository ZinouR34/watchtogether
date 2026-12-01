import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { requireApiUser } from "@/lib/auth/session";
import { leaveGroup } from "@/lib/services/groups";
import { idSchema } from "@/lib/validation/social";

export const POST = apiRoute<{ groupId: string }>(async (_request, { params }) => {
  const user = await requireApiUser();
  await leaveGroup(user, idSchema.parse((await params).groupId));
  return NextResponse.json({ ok: true });
});
