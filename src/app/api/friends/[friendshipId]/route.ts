import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { requireApiUser } from "@/lib/auth/session";
import { acceptFriendRequest, removeFriendship } from "@/lib/services/friends";
import { idSchema } from "@/lib/validation/social";

type Params = { friendshipId: string };

/** Accept an incoming friend request. */
export const PATCH = apiRoute<Params>(async (_request, { params }) => {
  const user = await requireApiUser();
  await acceptFriendRequest(user, idSchema.parse((await params).friendshipId));
  return NextResponse.json({ ok: true });
});

/** Decline / cancel a request, or remove a friend. */
export const DELETE = apiRoute<Params>(async (_request, { params }) => {
  const user = await requireApiUser();
  await removeFriendship(user, idSchema.parse((await params).friendshipId));
  return NextResponse.json({ ok: true });
});
