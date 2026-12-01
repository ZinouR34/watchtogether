import { NextResponse } from "next/server";
import { apiRoute, readJson } from "@/lib/api/handler";
import { requireApiUser } from "@/lib/auth/session";
import { deleteChannel, renameChannel } from "@/lib/services/groups";
import { idSchema, renameChannelSchema } from "@/lib/validation/social";

type Params = { channelId: string };

/** Owner: rename a channel. */
export const PATCH = apiRoute<Params>(async (request, { params }) => {
  const user = await requireApiUser();
  const { name } = renameChannelSchema.parse(await readJson(request));
  await renameChannel(user, idSchema.parse((await params).channelId), name);
  return NextResponse.json({ ok: true });
});

/** Owner: delete a channel (a group always keeps one text channel). */
export const DELETE = apiRoute<Params>(async (_request, { params }) => {
  const user = await requireApiUser();
  await deleteChannel(user, idSchema.parse((await params).channelId));
  return NextResponse.json({ ok: true });
});
