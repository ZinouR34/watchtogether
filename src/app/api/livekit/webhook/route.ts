import { NextResponse } from "next/server";
import { WebhookReceiver } from "livekit-server-sdk";
import { db } from "@/lib/db/client";
import { getEnv } from "@/lib/env";
import { roomIdFromLiveKitName } from "@/lib/livekit/tokens";

/**
 * LiveKit webhook receiver. Signature (JWT + body hash) is verified with the
 * API secret; unsigned or tampered requests are rejected. Keeps
 * RoomParticipant.leftAt accurate when users close the tab without leaving.
 */
export async function POST(request: Request) {
  const env = getEnv();
  const receiver = new WebhookReceiver(env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET);
  const body = await request.text();

  let event;
  try {
    event = await receiver.receive(body, request.headers.get("authorization") ?? undefined);
  } catch {
    return NextResponse.json({ error: "invalid signature" }, { status: 401 });
  }

  const roomId = event.room?.name ? roomIdFromLiveKitName(event.room.name) : null;
  const identity = event.participant?.identity;
  if (roomId && identity) {
    if (event.event === "participant_joined") {
      await db.roomParticipant.updateMany({ where: { roomId, userId: identity }, data: { leftAt: null } });
    } else if (event.event === "participant_left") {
      await db.roomParticipant.updateMany({ where: { roomId, userId: identity }, data: { leftAt: new Date() } });
    }
  }
  return NextResponse.json({ ok: true });
}
