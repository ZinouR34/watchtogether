import { NextResponse } from "next/server";
import { apiRoute, readJson } from "@/lib/api/handler";
import { requireApiUser } from "@/lib/auth/session";
import { issueMediaToken } from "@/lib/services/rooms";
import { tokenRequestSchema } from "@/lib/validation/room";

/**
 * Issues a short-lived LiveKit access token. Membership, room state, capacity
 * and publish permissions are all decided server-side — the client only names
 * the room it wants to enter.
 */
export const POST = apiRoute(async (request) => {
  const user = await requireApiUser();
  const { roomId } = tokenRequestSchema.parse(await readJson(request));
  return NextResponse.json(await issueMediaToken(user, roomId));
});
