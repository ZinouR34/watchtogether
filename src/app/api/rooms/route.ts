import { NextResponse } from "next/server";
import { apiRoute, readJson } from "@/lib/api/handler";
import { requireApiUser } from "@/lib/auth/session";
import { createRoom, listRoomsForUser } from "@/lib/services/rooms";
import { createRoomSchema } from "@/lib/validation/room";

export const GET = apiRoute(async () => {
  const user = await requireApiUser();
  return NextResponse.json({ rooms: await listRoomsForUser(user.id) });
});

export const POST = apiRoute(async (request) => {
  const user = await requireApiUser();
  const input = createRoomSchema.parse(await readJson(request));
  const room = await createRoom(user, input);
  return NextResponse.json({ room }, { status: 201 });
});
