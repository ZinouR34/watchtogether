import { signWebhook, WEBHOOK_SIGNATURE_HEADER, WEBHOOK_TIMESTAMP_HEADER } from "../../src/lib/media/keys.ts";
import type { MediaWebhookEvent } from "../../src/lib/media/protocol.ts";
import { log } from "./log.ts";

const ATTEMPTS = 3;

/**
 * Tells the app "this person's media connection ended" (closed the app, lost the
 * network, was kicked), so their voice state is cleared for everyone even if the
 * app could not say so itself. Signed; retried a few times; fire-and-forget.
 */
export function createWebhook(url: string | null, secret: string) {
  return (room: string, identity: string) => {
    if (!url) return;
    const event: MediaWebhookEvent = { event: "participant_left", room, identity, at: Date.now() };
    void deliver(url, secret, JSON.stringify(event));
  };
}

async function deliver(url: string, secret: string, body: string) {
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    const timestamp = Date.now();
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          [WEBHOOK_TIMESTAMP_HEADER]: String(timestamp),
          [WEBHOOK_SIGNATURE_HEADER]: signWebhook(secret, body, timestamp),
        },
        body,
        signal: AbortSignal.timeout(5000),
      });
      if (res.ok) return;
      if (res.status < 500) {
        log.warn(`webhook rejected (${res.status}) — is MEDIA_SECRET the same as the app's?`);
        return;
      }
    } catch (error) {
      if (attempt === ATTEMPTS) log.warn("webhook delivery failed", error);
    }
    await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
  }
}
