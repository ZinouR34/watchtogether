import { describe, expect, it } from "vitest";
import { signWebhook, verifyMediaToken, verifyWebhook } from "@/lib/media/keys";
import { createVoiceToken, VOICE_PUBLISH_SOURCES } from "@/lib/media/tokens";

const secret = "unit-test-media-secret-which-is-definitely-long-enough";

describe("voice tokens", () => {
  it("lets members publish voice and screen share, nothing else", () => {
    expect(VOICE_PUBLISH_SOURCES).toEqual(["mic", "screen", "screen-audio"]);
  });

  it("is signed for exactly one voice channel and person", () => {
    const token = createVoiceToken({ secret, channelId: "chan1", identity: "user1", name: "Alex", username: "alex", avatar: "rose", ttlSeconds: 120 });
    const claims = verifyMediaToken(secret, token);
    expect(claims).toMatchObject({ sub: "user1", room: "chan1", name: "Alex", username: "alex", avatar: "rose", publish: VOICE_PUBLISH_SOURCES });
    expect(claims!.exp - Math.floor(Date.now() / 1000)).toBeLessThanOrEqual(120);
  });

  it("is rejected with the wrong secret, once expired, or when altered", () => {
    const now = Date.now();
    const token = createVoiceToken({ secret, channelId: "c", identity: "u", name: "n", username: "n", avatar: "violet", ttlSeconds: 60 });
    expect(verifyMediaToken("another-secret-that-is-long-enough-too-0123", token)).toBeNull();
    expect(verifyMediaToken(secret, token, now + 61_000)).toBeNull();
    const [header, payload, signature] = token.split(".");
    const elevated = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload, "base64url").toString()), room: "other" })).toString("base64url");
    expect(verifyMediaToken(secret, `${header}.${elevated}.${signature}`)).toBeNull();
  });
});

describe("media webhooks", () => {
  it("accepts the media server's signature and nothing else", () => {
    const body = JSON.stringify({ event: "participant_left", room: "c", identity: "u", at: 1 });
    const now = Date.now();
    const signature = signWebhook(secret, body, now);
    expect(verifyWebhook(secret, body, String(now), signature, now)).toBe(true);
    expect(verifyWebhook(secret, body.replace('"u"', '"x"'), String(now), signature, now)).toBe(false);
    expect(verifyWebhook("another-secret-that-is-long-enough-too-0123", body, String(now), signature, now)).toBe(false);
    expect(verifyWebhook(secret, body, String(now - 10 * 60_000), signWebhook(secret, body, now - 10 * 60_000), now)).toBe(false);
  });
});
