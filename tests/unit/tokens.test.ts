import { TokenVerifier, TrackSource } from "livekit-server-sdk";
import { describe, expect, it } from "vitest";
import {
  buildVoiceGrant,
  channelIdFromRoomName,
  createVoiceToken,
  parseParticipantMetadata,
  voiceRoomName,
} from "@/lib/livekit/tokens";

const apiKey = "APIunitTestKey";
const apiSecret = "unit-test-secret-which-is-definitely-long-enough";

describe("voice grants", () => {
  it("members publish voice and screen share, nothing else", () => {
    const grant = buildVoiceGrant("wt_vc_abc");
    expect(grant.canPublishSources).toEqual([TrackSource.MICROPHONE, TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO]);
    expect(grant).toMatchObject({ room: "wt_vc_abc", roomJoin: true, canSubscribe: true, canPublish: true });
  });

  it("never grants data publishing, metadata updates or admin rights", () => {
    expect(buildVoiceGrant("r")).toMatchObject({
      canPublishData: false,
      canUpdateOwnMetadata: false,
      roomAdmin: false,
      roomCreate: false,
      roomList: false,
    });
  });
});

describe("createVoiceToken", () => {
  it("issues a signed token for exactly one voice channel", async () => {
    const jwt = await createVoiceToken({
      apiKey,
      apiSecret,
      channelId: "chan1",
      identity: "user1",
      name: "Alex",
      metadata: { avatar: "rose", username: "alex" },
      ttlSeconds: 120,
    });
    const claims = await new TokenVerifier(apiKey, apiSecret).verify(jwt);
    expect(claims.sub).toBe("user1");
    expect(claims.name).toBe("Alex");
    expect(claims.video).toMatchObject({ room: "wt_vc_chan1", roomJoin: true, canPublishData: false });
    expect(parseParticipantMetadata(claims.metadata)).toEqual({ avatar: "rose", username: "alex" });
    expect((claims.exp ?? 0) - Math.floor(Date.now() / 1000)).toBeLessThanOrEqual(120);
  });

  it("is rejected with the wrong secret", async () => {
    const jwt = await createVoiceToken({
      apiKey,
      apiSecret,
      channelId: "c",
      identity: "u",
      name: "n",
      metadata: { avatar: "violet", username: "n" },
    });
    await expect(new TokenVerifier(apiKey, "another-secret-that-is-long-enough-too").verify(jwt)).rejects.toThrow();
  });
});

describe("room naming and metadata", () => {
  it("round-trips voice channel ids through LiveKit room names", () => {
    expect(voiceRoomName("abc")).toBe("wt_vc_abc");
    expect(channelIdFromRoomName("wt_vc_abc")).toBe("abc");
    expect(channelIdFromRoomName("other_abc")).toBeNull();
  });

  it("parses metadata defensively", () => {
    expect(parseParticipantMetadata(null)).toBeNull();
    expect(parseParticipantMetadata("not json")).toBeNull();
    expect(parseParticipantMetadata('{"avatar":5}')).toEqual({ avatar: "violet", username: "" });
  });
});
