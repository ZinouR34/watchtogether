import { describe, expect, it } from "vitest";
import {
  canAccessRoom,
  canJoinRoom,
  canManageRoom,
  canPostMessage,
  canPublishScreen,
  canUseMicrophone,
  effectiveStatus,
  hasCapacity,
  type MembershipView,
  type RoomPolicyView,
} from "@/lib/services/permissions";

const now = new Date("2026-06-01T12:00:00Z");
const HOST = "host-user";
const VIEWER = "viewer-user";
const STRANGER = "stranger-user";

function room(overrides: Partial<RoomPolicyView> = {}): RoomPolicyView {
  return {
    hostId: HOST,
    status: "ACTIVE",
    expiresAt: new Date(now.getTime() + 3_600_000),
    isPrivate: true,
    maxParticipants: 10,
    allowChat: true,
    allowViewerMic: true,
    ...overrides,
  };
}

const viewer: MembershipView = { role: "VIEWER", canSpeak: true, removedAt: null };
const removed: MembershipView = { role: "VIEWER", canSpeak: true, removedAt: new Date(now) };
const hostMembership: MembershipView = { role: "HOST", canSpeak: true, removedAt: null };

describe("effectiveStatus", () => {
  it("treats an ACTIVE room past expiry as EXPIRED", () => {
    expect(effectiveStatus(room({ expiresAt: new Date(now.getTime() - 1) }), now)).toBe("EXPIRED");
    expect(effectiveStatus(room({ expiresAt: now }), now)).toBe("EXPIRED");
    expect(effectiveStatus(room(), now)).toBe("ACTIVE");
    expect(effectiveStatus(room({ status: "CLOSED" }), now)).toBe("CLOSED");
  });
});

describe("canAccessRoom", () => {
  it("lets the host and members in", () => {
    expect(canAccessRoom(room(), hostMembership, HOST, now)).toEqual({ ok: true });
    expect(canAccessRoom(room(), viewer, VIEWER, now)).toEqual({ ok: true });
  });

  it("hides private rooms from non-members (404, not 403)", () => {
    expect(canAccessRoom(room(), null, STRANGER, now)).toEqual({ ok: false, code: "NOT_FOUND" });
  });

  it("asks non-members of link-joinable rooms to join first", () => {
    expect(canAccessRoom(room({ isPrivate: false }), null, STRANGER, now)).toEqual({ ok: false, code: "FORBIDDEN" });
  });

  it("blocks removed members, closed and expired rooms", () => {
    expect(canAccessRoom(room(), removed, VIEWER, now)).toEqual({ ok: false, code: "REMOVED_FROM_ROOM" });
    expect(canAccessRoom(room({ status: "CLOSED" }), viewer, VIEWER, now)).toEqual({ ok: false, code: "ROOM_CLOSED" });
    expect(canAccessRoom(room({ expiresAt: new Date(0) }), viewer, VIEWER, now)).toEqual({
      ok: false,
      code: "ROOM_EXPIRED",
    });
    expect(canAccessRoom(room({ status: "CLOSED" }), hostMembership, HOST, now).ok).toBe(false);
  });
});

describe("canJoinRoom", () => {
  it("requires the invite code for private rooms", () => {
    expect(canJoinRoom(room(), null, STRANGER, now, true)).toEqual({ ok: true });
    expect(canJoinRoom(room(), null, STRANGER, now, false)).toEqual({ ok: false, code: "NOT_FOUND" });
  });

  it("allows joining link rooms by URL", () => {
    expect(canJoinRoom(room({ isPrivate: false }), null, STRANGER, now, false)).toEqual({ ok: true });
  });

  it("never lets removed users back in, even with a valid invite", () => {
    expect(canJoinRoom(room(), removed, VIEWER, now, true)).toEqual({ ok: false, code: "REMOVED_FROM_ROOM" });
  });

  it("rejects joining closed or expired rooms", () => {
    expect(canJoinRoom(room({ status: "CLOSED" }), null, STRANGER, now, true).ok).toBe(false);
    expect(canJoinRoom(room({ expiresAt: new Date(0) }), null, STRANGER, now, true).ok).toBe(false);
  });
});

describe("canManageRoom", () => {
  it("is host-only", () => {
    expect(canManageRoom(room(), HOST, now)).toEqual({ ok: true });
    expect(canManageRoom(room(), VIEWER, now)).toEqual({ ok: false, code: "HOST_ONLY" });
  });

  it("cannot manage a room that already ended", () => {
    expect(canManageRoom(room({ status: "CLOSED" }), HOST, now)).toEqual({ ok: false, code: "ROOM_CLOSED" });
  });
});

describe("canPostMessage", () => {
  it("respects the room chat switch for viewers only", () => {
    const noChat = room({ allowChat: false });
    expect(canPostMessage(noChat, viewer, VIEWER, now)).toEqual({ ok: false, code: "CHAT_DISABLED" });
    expect(canPostMessage(noChat, hostMembership, HOST, now)).toEqual({ ok: true });
  });

  it("requires membership", () => {
    expect(canPostMessage(room(), null, STRANGER, now).ok).toBe(false);
    expect(canPostMessage(room(), removed, VIEWER, now).ok).toBe(false);
  });
});

describe("media permissions", () => {
  it("only hosts publish screen share", () => {
    expect(canPublishScreen("HOST")).toBe(true);
    expect(canPublishScreen("VIEWER")).toBe(false);
  });

  it("combines the room switch with the per-viewer permission", () => {
    expect(canUseMicrophone(room(), viewer)).toBe(true);
    expect(canUseMicrophone(room({ allowViewerMic: false }), viewer)).toBe(false);
    expect(canUseMicrophone(room(), { ...viewer!, canSpeak: false })).toBe(false);
    expect(canUseMicrophone(room({ allowViewerMic: false }), hostMembership)).toBe(true);
    expect(canUseMicrophone(room(), null)).toBe(false);
    expect(canUseMicrophone(room(), removed)).toBe(false);
  });
});

describe("hasCapacity", () => {
  it("allows up to maxParticipants concurrent viewers", () => {
    expect(hasCapacity(0, 10)).toBe(true);
    expect(hasCapacity(9, 10)).toBe(true);
    expect(hasCapacity(10, 10)).toBe(false);
    expect(hasCapacity(1, 1)).toBe(false);
  });
});
