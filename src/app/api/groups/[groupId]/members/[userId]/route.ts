import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { requireApiUser } from "@/lib/auth/session";
import { removeMember } from "@/lib/services/groups";
import { idSchema } from "@/lib/validation/social";

/** Owner: remove someone from the group. */
export const DELETE = apiRoute<{ groupId: string; userId: string }>(async (_request, { params }) => {
  const user = await requireApiUser();
  const { groupId, userId } = await params;
  await removeMember(user, idSchema.parse(groupId), idSchema.parse(userId));
  return NextResponse.json({ ok: true });
});
