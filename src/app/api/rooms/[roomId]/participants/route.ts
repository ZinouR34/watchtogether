import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { requireApiUser } from "@/lib/auth/session";
import { listParticipants } from "@/lib/services/rooms";
import { idSchema } from "@/lib/validation/room";

export const GET = apiRoute<{ roomId: string }>(async (_request, { params }) => {
  const user = await requireApiUser();
  const roomId = idSchema.parse((await params).roomId);
  return NextResponse.json({ participants: await listParticipants(user, roomId) });
});
