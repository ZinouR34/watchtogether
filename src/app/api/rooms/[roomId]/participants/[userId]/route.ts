import { NextResponse } from "next/server";
import { apiRoute, readJson } from "@/lib/api/handler";
import { requireApiUser } from "@/lib/auth/session";
import { removeParticipant, setParticipantMicrophone } from "@/lib/services/rooms";
import { idSchema, participantUpdateSchema } from "@/lib/validation/room";

type Params = { roomId: string; userId: string };

/** Host-only: allow / revoke a viewer's microphone. */
export const PATCH = apiRoute<Params>(async (request, { params }) => {
  const user = await requireApiUser();
  const { roomId, userId } = await params;
  const { canSpeak } = participantUpdateSchema.parse(await readJson(request));
  await setParticipantMicrophone(user, idSchema.parse(roomId), idSchema.parse(userId), canSpeak);
  return NextResponse.json({ ok: true });
});

/** Host-only: remove a viewer from the room (they cannot re-join). */
export const DELETE = apiRoute<Params>(async (_request, { params }) => {
  const user = await requireApiUser();
  const { roomId, userId } = await params;
  await removeParticipant(user, idSchema.parse(roomId), idSchema.parse(userId));
  return NextResponse.json({ ok: true });
});
