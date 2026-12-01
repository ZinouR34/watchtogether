import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { requireApiUser } from "@/lib/auth/session";
import { deleteInvite } from "@/lib/services/invites";
import { idSchema } from "@/lib/validation/social";

/** Decline (invitee) or withdraw (inviter / owner) an invitation. */
export const DELETE = apiRoute<{ inviteId: string }>(async (_request, { params }) => {
  const user = await requireApiUser();
  await deleteInvite(user, idSchema.parse((await params).inviteId));
  return NextResponse.json({ ok: true });
});
