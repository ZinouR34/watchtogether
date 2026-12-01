import { NextResponse } from "next/server";
import { apiRoute, readJson } from "@/lib/api/handler";
import { requireApiUser } from "@/lib/auth/session";
import { createChannel } from "@/lib/services/groups";
import { createChannelSchema, idSchema } from "@/lib/validation/social";

/** Owner: add a text or voice channel. */
export const POST = apiRoute<{ groupId: string }>(async (request, { params }) => {
  const user = await requireApiUser();
  const groupId = idSchema.parse((await params).groupId);
  const channel = await createChannel(user, groupId, createChannelSchema.parse(await readJson(request)));
  return NextResponse.json({ channel }, { status: 201 });
});
