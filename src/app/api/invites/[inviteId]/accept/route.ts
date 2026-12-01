import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { requireApiUser } from "@/lib/auth/session";
import { acceptInvite } from "@/lib/services/invites";
import { idSchema } from "@/lib/validation/social";

export const POST = apiRoute<{ inviteId: string }>(async (_request, { params }) => {
  const user = await requireApiUser();
  return NextResponse.json(await acceptInvite(user, idSchema.parse((await params).inviteId)));
});
