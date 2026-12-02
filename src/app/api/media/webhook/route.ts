import { NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { verifyWebhook, WEBHOOK_SIGNATURE_HEADER, WEBHOOK_TIMESTAMP_HEADER } from "@/lib/media/keys";
import type { MediaWebhookEvent } from "@/lib/media/protocol";
import { onVoiceParticipantLeft } from "@/lib/services/voice";

const MAX_BODY_BYTES = 4096;

/**
 * Media server webhook. The HMAC signature (timestamp + body, MEDIA_SECRET) is
 * verified; unsigned, altered or replayed requests are rejected. When someone's
 * media connection ends without the app saying so (crash, network loss), they
 * are taken out of the voice channel for everyone else.
 */
export async function POST(request: Request) {
  const body = await request.text();
  if (body.length > MAX_BODY_BYTES) return NextResponse.json({ error: "too large" }, { status: 413 });
  const valid = verifyWebhook(
    getEnv().MEDIA_SECRET,
    body,
    request.headers.get(WEBHOOK_TIMESTAMP_HEADER),
    request.headers.get(WEBHOOK_SIGNATURE_HEADER),
  );
  if (!valid) return NextResponse.json({ error: "invalid signature" }, { status: 401 });

  let event: Partial<MediaWebhookEvent>;
  try {
    event = JSON.parse(body) as Partial<MediaWebhookEvent>;
  } catch {
    return NextResponse.json({ error: "invalid body" }, { status: 400 });
  }
  if (event.event === "participant_left" && typeof event.room === "string" && typeof event.identity === "string") {
    await onVoiceParticipantLeft(event.room, event.identity);
  }
  return NextResponse.json({ ok: true });
}
