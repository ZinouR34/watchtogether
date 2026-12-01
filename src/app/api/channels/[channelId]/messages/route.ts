import { NextResponse } from "next/server";
import { apiRoute, readJson } from "@/lib/api/handler";
import { requireApiUser } from "@/lib/auth/session";
import { listChannelMessages, postChannelMessage } from "@/lib/services/messages";
import { idSchema, messagesQuerySchema } from "@/lib/validation/social";

type Params = { channelId: string };

export const GET = apiRoute<Params>(async (request, { params }) => {
  const user = await requireApiUser();
  const channelId = idSchema.parse((await params).channelId);
  const { before } = messagesQuerySchema.parse({ before: request.nextUrl.searchParams.get("before") ?? undefined });
  return NextResponse.json(await listChannelMessages(user, channelId, before));
});

export const POST = apiRoute<Params>(async (request, { params }) => {
  const user = await requireApiUser();
  const channelId = idSchema.parse((await params).channelId);
  const body = (await readJson(request)) as { content?: unknown };
  return NextResponse.json({ message: await postChannelMessage(user, channelId, body?.content) }, { status: 201 });
});
