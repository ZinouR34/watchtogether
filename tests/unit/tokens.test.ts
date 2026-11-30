import { TokenVerifier, TrackSource } from "livekit-server-sdk";
import { describe, expect, it } from "vitest";
import {
  allowedPublishSources,
  buildVideoGrant,
  createParticipantToken,
  liveKitRoomName,
  parseParticipantMetadata,
  roomIdFromLiveKitName,
} from "@/lib/livekit/tokens";

const apiKey = "APIunitTestKey";
const apiSecret = "unit-test-secret-which-is-definitely-long-enough";

describe("publish permissions", () => {
  it("lets the host publish screen, screen audio and microphone", () => {
    expect(allowedPublishSources({ role: "HOST", canSpeak: false, allowViewerMic: false })).toEqual([
      TrackSource.SCREEN_SHARE,
      TrackSource.SCREEN_SHARE_AUDIO,
      TrackSource.MICROPHONE,
    ]);
  });

  it("limits viewers to the microphone, and only when allowed", () => {
    expect(allowedPublishSources({ role: "VIEWER", canSpeak: true, allowViewerMic: true })).toEqual([TrackSource.MICROPHONE]);
    expect(allowedPublishSources({ role: "VIEWER", canSpeak: false, allowViewerMic: true })).toEqual([]);
    expect(allowedPublishSources({ role: "VIEWER", canSpeak: true, allowViewerMic: false })).toEqual([]);
  });

  it("never grants data publishing, metadata updates or admin rights", () => {
    for (const role of ["HOST", "VIEWER"] as const) {
      const grant = buildVideoGrant("wt_room", { role, canSpeak: true, allowViewerMic: true });
      expect(grant).toMatchObject({
        room: "wt_room",
        roomJoin: true,
        canSubscribe: true,
        canPublishData: false,
        canUpdateOwnMetadata: false,
        roomAdmin: false,
        roomCreate: false,
        roomList: false,
      });
    }
    const muted = buildVideoGrant("wt_room", { role: "VIEWER", canSpeak: false, allowViewerMic: true });
    expect(muted.canPublish).toBe(false);
  });
});

describe("createParticipantToken", () => {
  it("produces a signed JWT scoped to one room with the right grants", async () => {
    const jwt = await createParticipantToken({
      apiKey,
      apiSecret,
      roomId: "room123",
      identity: "user-1",
      name: "Alex",
      metadata: { role: "VIEWER", avatar: "ocean" },
      permissions: { role: "VIEWER", canSpeak: true, allowViewerMic: true },
      ttlSeconds: 600,
    });

    const claims = await new TokenVerifier(apiKey, apiSecret).verify(jwt);
    expect(claims.sub).toBe("user-1");
    expect(claims.name).toBe("Alex");
    expect(claims.video?.room).toBe("wt_room123");
    expect(claims.video?.roomJoin).toBe(true);
    expect(claims.video?.canPublishData).toBe(false);
    expect(claims.video?.canPublishSources).toEqual(["microphone"]);
    expect(JSON.parse(claims.metadata ?? "{}")).toEqual({ role: "VIEWER", avatar: "ocean" });
    expect((claims.exp ?? 0) - (claims.nbf ?? claims.iat ?? 0)).toBeLessThanOrEqual(600);
  });

  it("is rejected when verified with another secret", async () => {
    const jwt = await createParticipantToken({
      apiKey,
      apiSecret,
      roomId: "r",
      identity: "u",
      name: "n",
      metadata: { role: "HOST", avatar: "violet" },
      permissions: { role: "HOST", canSpeak: true, allowViewerMic: true },
    });
    await expect(new TokenVerifier(apiKey, "another-secret-another-secret-another-secret").verify(jwt)).rejects.toThrow();
  });
});

describe("room naming and metadata", () => {
  it("namespaces LiveKit room names", () => {
    expect(liveKitRoomName("abc")).toBe("wt_abc");
    expect(roomIdFromLiveKitName("wt_abc")).toBe("abc");
    expect(roomIdFromLiveKitName("other_abc")).toBeNull();
  });

  it("parses metadata defensively", () => {
    expect(parseParticipantMetadata('{"role":"HOST","avatar":"rose"}')).toEqual({ role: "HOST", avatar: "rose" });
    expect(parseParticipantMetadata('{"role":"ADMIN"}')).toBeNull();
    expect(parseParticipantMetadata("not json")).toBeNull();
    expect(parseParticipantMetadata(undefined)).toBeNull();
  });
});
