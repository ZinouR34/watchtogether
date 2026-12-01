import { afterEach, describe, expect, it, vi } from "vitest";
import { RealtimeHub, type VoiceEntry } from "@/lib/realtime/hub";

const entry = (userId: string, channelId: string, groupId = "g1"): VoiceEntry => ({
  user: { id: userId, name: userId, username: userId, avatar: "violet" },
  groupId,
  channelId,
  muted: false,
  deafened: false,
  sharing: false,
  joinedAt: new Date(),
});

afterEach(() => {
  vi.useRealTimers();
});

describe("RealtimeHub", () => {
  it("delivers events only to the targeted users' connections", () => {
    const hub = new RealtimeHub();
    const a: unknown[] = [];
    const b: unknown[] = [];
    hub.connect("a", (e) => a.push(e), () => undefined);
    hub.connect("a", (e) => a.push(e), () => undefined); // a second window
    hub.connect("b", (e) => b.push(e), () => undefined);
    hub.publish(["a", "a"], { type: "friends.changed" });
    expect(a).toHaveLength(2);
    expect(b).toHaveLength(0);
  });

  it("reports presence once, waits out reconnects, and clears voice when going offline", () => {
    vi.useFakeTimers();
    const hub = new RealtimeHub();
    const presence: Array<[string, boolean, VoiceEntry | null]> = [];
    hub.onPresence((id, online, voice) => presence.push([id, online, voice]));

    const first = hub.connect("a", () => undefined, () => undefined);
    expect(presence).toEqual([["a", true, null]]);
    hub.setVoice("a", entry("a", "c1"));

    hub.disconnect(first);
    expect(hub.isOnline("a")).toBe(true); // grace period
    hub.connect("a", () => undefined, () => undefined); // page reload
    vi.advanceTimersByTime(20_000);
    expect(presence).toHaveLength(1);
    expect(hub.getVoice("a")).not.toBeNull();

    hub.closeUser("a");
    vi.advanceTimersByTime(20_000);
    expect(hub.isOnline("a")).toBe(false);
    expect(presence[1]).toEqual(["a", false, expect.objectContaining({ channelId: "c1" })]);
    expect(hub.getVoice("a")).toBeNull();
  });

  it("tracks who is in which voice channel", () => {
    const hub = new RealtimeHub();
    hub.setVoice("a", entry("a", "c1"));
    hub.setVoice("b", entry("b", "c1"));
    hub.setVoice("c", entry("c", "c2", "g2"));
    expect(hub.voiceChannelState("g1", "c1").members.map((m) => m.user.id)).toEqual(["a", "b"]);
    expect(hub.voiceStatesForGroups(["g1"]).map((s) => s.channelId)).toEqual(["c1"]);
    expect(hub.clearVoiceWhere((e) => e.groupId === "g2").map((e) => e.user.id)).toEqual(["c"]);
    expect(hub.setVoice("a", null)?.channelId).toBe("c1");
  });
});
