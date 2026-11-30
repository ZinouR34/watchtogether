import { NextResponse } from "next/server";
import { apiRoute, readJson } from "@/lib/api/handler";
import { requireApiUser } from "@/lib/auth/session";
import { closeRoom, getRoomDetails, updateRoomSettings } from "@/lib/services/rooms";
import { idSchema, updateRoomSchema } from "@/lib/validation/room";

type Params = { roomId: string };

export const GET = apiRoute<Params>(async (_request, { params }) => {
  const user = await requireApiUser();
  const roomId = idSchema.parse((await params).roomId);
  return NextResponse.json({ room: await getRoomDetails(user, roomId) });
});

/** Host-only: update room settings / participant permissions. */
export const PATCH = apiRoute<Params>(async (request, { params }) => {
  const user = await requireApiUser();
  const roomId = idSchema.parse((await params).roomId);
  const patch = updateRoomSchema.parse(await readJson(request));
  return NextResponse.json({ room: await updateRoomSettings(user, roomId, patch) });
});

/** Host-only: close the room for everyone. */
export const DELETE = apiRoute<Params>(async (_request, { params }) => {
  const user = await requireApiUser();
  const roomId = idSchema.parse((await params).roomId);
  await closeRoom(user, roomId);
  return NextResponse.json({ ok: true });
});
