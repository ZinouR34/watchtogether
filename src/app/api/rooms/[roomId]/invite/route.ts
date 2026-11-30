import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { requireApiUser } from "@/lib/auth/session";
import { regenerateInvite } from "@/lib/services/rooms";
import { idSchema } from "@/lib/validation/room";

/** Host-only: rotate the invitation code, revoking previously shared links. */
export const POST = apiRoute<{ roomId: string }>(async (_request, { params }) => {
  const user = await requireApiUser();
  const roomId = idSchema.parse((await params).roomId);
  return NextResponse.json(await regenerateInvite(user, roomId));
});
