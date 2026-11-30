import { NextResponse } from "next/server";
import { z } from "zod";
import { apiRoute, readJson } from "@/lib/api/handler";
import { requireApiUser } from "@/lib/auth/session";
import { joinRoom } from "@/lib/services/rooms";
import { idSchema, joinRoomSchema } from "@/lib/validation/room";

const bodySchema = z.union([joinRoomSchema, z.object({ roomId: idSchema })]);

/** Join by invitation (link or code), or by room id for non-private rooms. */
export const POST = apiRoute(async (request) => {
  const user = await requireApiUser();
  const body = bodySchema.parse(await readJson(request));
  const result = await joinRoom(user, "invite" in body ? { inviteCode: body.invite } : { roomId: body.roomId });
  return NextResponse.json(result);
});
