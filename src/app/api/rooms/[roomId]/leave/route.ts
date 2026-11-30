import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { requireApiUser } from "@/lib/auth/session";
import { leaveRoom } from "@/lib/services/rooms";
import { idSchema } from "@/lib/validation/room";

export const POST = apiRoute<{ roomId: string }>(async (_request, { params }) => {
  const user = await requireApiUser();
  const roomId = idSchema.parse((await params).roomId);
  await leaveRoom(user, roomId);
  return NextResponse.json({ ok: true });
});
