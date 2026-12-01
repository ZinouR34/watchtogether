import { NextResponse } from "next/server";
import { apiRoute, readJson } from "@/lib/api/handler";
import { requireApiUser } from "@/lib/auth/session";
import { listFriends, sendFriendRequest } from "@/lib/services/friends";
import { friendRequestSchema } from "@/lib/validation/social";

export const GET = apiRoute(async () => {
  const user = await requireApiUser();
  return NextResponse.json(await listFriends(user.id));
});

/** Add a friend by username (accepts their request if they already sent one). */
export const POST = apiRoute(async (request) => {
  const user = await requireApiUser();
  const { username } = friendRequestSchema.parse(await readJson(request));
  return NextResponse.json(await sendFriendRequest(user, username), { status: 201 });
});
