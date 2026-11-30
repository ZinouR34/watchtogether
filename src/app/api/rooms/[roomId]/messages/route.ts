import { NextResponse } from "next/server";
import { apiRoute, readJson } from "@/lib/api/handler";
import { requireApiUser } from "@/lib/auth/session";
import { listMessages, postMessage } from "@/lib/services/messages";
import { idSchema, messagesQuerySchema } from "@/lib/validation/room";

type Params = { roomId: string };

export const GET = apiRoute<Params>(async (request, { params }) => {
  const user = await requireApiUser();
  const roomId = idSchema.parse((await params).roomId);
  const { before } = messagesQuerySchema.parse({
    before: request.nextUrl.searchParams.get("before") ?? undefined,
  });
  return NextResponse.json(await listMessages(user, roomId, before));
});

export const POST = apiRoute<Params>(async (request, { params }) => {
  const user = await requireApiUser();
  const roomId = idSchema.parse((await params).roomId);
  const body = (await readJson(request)) as { content?: unknown };
  const message = await postMessage(user, roomId, body?.content);
  return NextResponse.json({ message }, { status: 201 });
});
