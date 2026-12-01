import { NextResponse } from "next/server";
import { apiRoute, readJson } from "@/lib/api/handler";
import { requireApiUser } from "@/lib/auth/session";
import { inviteFriend } from "@/lib/services/invites";
import { idSchema, inviteSchema } from "@/lib/validation/social";

/** Invite one of your friends into the group. */
export const POST = apiRoute<{ groupId: string }>(async (request, { params }) => {
  const user = await requireApiUser();
  const groupId = idSchema.parse((await params).groupId);
  const { userId } = inviteSchema.parse(await readJson(request));
  await inviteFriend(user, groupId, userId);
  return NextResponse.json({ ok: true }, { status: 201 });
});
