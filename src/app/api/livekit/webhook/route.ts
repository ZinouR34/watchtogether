import { NextResponse } from "next/server";
import { WebhookReceiver } from "livekit-server-sdk";
import { getEnv } from "@/lib/env";
import { channelIdFromRoomName } from "@/lib/livekit/tokens";
import { onVoiceParticipantLeft } from "@/lib/services/voice";

/**
 * LiveKit webhook receiver. Signature (JWT + body hash) is verified with the
 * API secret; unsigned or tampered requests are rejected. When someone's media
 * connection ends without the app saying so (crash, network loss), they are
 * taken out of the voice channel for everyone else.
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

  const channelId = event.room?.name ? channelIdFromRoomName(event.room.name) : null;
  const identity = event.participant?.identity;
  if (channelId && identity && event.event === "participant_left") await onVoiceParticipantLeft(channelId, identity);
  return NextResponse.json({ ok: true });
}
