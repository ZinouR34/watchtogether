import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isValidApiKey,
  mediaApiKey,
  signMediaToken,
  signWebhook,
  verifyMediaToken,
  verifyWebhook,
} from "../../src/lib/media/keys.ts";

const secret = "a-media-secret-that-is-long-enough-0123456789";
const input = { sub: "user1", room: "chan1", name: "Alex", username: "alex", avatar: "rose", publish: ["mic" as const, "screen" as const] };

describe("media tokens", () => {
  it("round-trips the claims for one room", () => {
    const claims = verifyMediaToken(secret, signMediaToken(secret, input, 120));
    assert.ok(claims);
    assert.equal(claims.sub, "user1");
    assert.equal(claims.room, "chan1");
    assert.deepEqual(claims.publish, ["mic", "screen"]);
    assert.ok(claims.exp - claims.iat === 120);
  });

  it("rejects another secret, tampering, expiry and junk", () => {
    const token = signMediaToken(secret, input, 60, 1_000_000_000);
    assert.equal(verifyMediaToken("another-secret-that-is-long-enough-0123456789", token, 1_000_000_000), null);
    assert.equal(verifyMediaToken(secret, token, 1_000_000_000 + 61_000), null, "expired");
    const [h, p, s] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p, "base64url").toString()), room: "other" })).toString("base64url");
    assert.equal(verifyMediaToken(secret, `${h}.${forged}.${s}`, 1_000_000_000), null, "tampered payload");
    for (const junk of [undefined, 5, "", "a.b", "a.b.c", "x".repeat(5000)]) assert.equal(verifyMediaToken(secret, junk), null);
  });

  it("refuses unsigned or other-algorithm tokens", () => {
    const token = signMediaToken(secret, input);
    const [, payload] = token.split(".");
    const none = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
    assert.equal(verifyMediaToken(secret, `${none}.${payload}.`), null);
  });

  it("refuses tokens granting unknown sources", () => {
    const token = signMediaToken(secret, { ...input, publish: ["camera" as never] });
    assert.equal(verifyMediaToken(secret, token), null);
  });
});

describe("webhooks and API key", () => {
  it("verifies a fresh signature and rejects old or altered ones", () => {
    const body = JSON.stringify({ event: "participant_left", room: "r", identity: "u", at: 1 });
    const now = Date.now();
    const signature = signWebhook(secret, body, now);
    assert.equal(verifyWebhook(secret, body, String(now), signature, now), true);
    assert.equal(verifyWebhook(secret, `${body} `, String(now), signature, now), false, "altered body");
    assert.equal(verifyWebhook(secret, body, String(now), signature, now + 6 * 60_000), false, "replayed later");
    assert.equal(verifyWebhook(secret, body, null, signature, now), false);
    assert.equal(verifyWebhook(secret, body, String(now), "zz", now), false);
  });

  it("derives different keys per purpose", () => {
    const key = mediaApiKey(secret);
    assert.equal(isValidApiKey(secret, key), true);
    assert.equal(isValidApiKey(secret, `${key}x`), false);
    assert.equal(isValidApiKey(secret, null), false);
    assert.notEqual(key, signWebhook(secret, "", 0));
  });
});
