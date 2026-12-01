import { describe, expect, it } from "vitest";
import {
  canDeleteChannel,
  canInvite,
  canLeaveGroup,
  canManageGroup,
  canRemoveMember,
  canUseGroup,
  friendRequestAction,
  pairKey,
} from "@/lib/services/permissions";

describe("friendships", () => {
  it("uses one key per pair regardless of who asked", () => {
    expect(pairKey("b", "a")).toBe("a:b");
    expect(pairKey("a", "b")).toBe("a:b");
  });

  it("decides what 'add friend' does", () => {
    expect(friendRequestAction("a", "a", null)).toEqual({ ok: false, code: "CANNOT_FRIEND_SELF" });
    expect(friendRequestAction("a", "b", null)).toEqual({ ok: true, action: "create" });
    expect(friendRequestAction("a", "b", { requesterId: "a", status: "PENDING" })).toEqual({ ok: false, code: "REQUEST_ALREADY_SENT" });
    expect(friendRequestAction("a", "b", { requesterId: "b", status: "PENDING" })).toEqual({ ok: true, action: "accept" });
    expect(friendRequestAction("a", "b", { requesterId: "b", status: "ACCEPTED" })).toEqual({ ok: false, code: "ALREADY_FRIENDS" });
  });
});

describe("group roles", () => {
  it("members use the group, owners manage it, outsiders see nothing", () => {
    expect(canUseGroup("MEMBER")).toEqual({ ok: true });
    expect(canUseGroup(null)).toEqual({ ok: false, code: "NOT_FOUND" });
    expect(canManageGroup("OWNER")).toEqual({ ok: true });
    expect(canManageGroup("MEMBER")).toEqual({ ok: false, code: "OWNER_ONLY" });
    expect(canManageGroup(null)).toEqual({ ok: false, code: "NOT_FOUND" });
  });

  it("owners delete instead of leaving", () => {
    expect(canLeaveGroup("MEMBER")).toEqual({ ok: true });
    expect(canLeaveGroup("OWNER")).toEqual({ ok: false, code: "OWNER_CANNOT_LEAVE" });
  });

  it("owners remove members, never themselves", () => {
    expect(canRemoveMember("OWNER", "o", "m", "MEMBER")).toEqual({ ok: true });
    expect(canRemoveMember("OWNER", "o", "o", "OWNER")).toEqual({ ok: false, code: "FORBIDDEN" });
    expect(canRemoveMember("MEMBER", "m", "x", "MEMBER")).toEqual({ ok: false, code: "OWNER_ONLY" });
    expect(canRemoveMember("OWNER", "o", "x", null)).toEqual({ ok: false, code: "NOT_FOUND" });
  });
});

describe("invites", () => {
  const base = {
    inviterRole: "MEMBER" as const,
    areFriends: true,
    inviteeIsMember: false,
    alreadyInvited: false,
    memberCount: 3,
    maxMembers: 100,
  };

  it("needs membership, friendship, a free seat and no duplicate", () => {
    expect(canInvite(base)).toEqual({ ok: true });
    expect(canInvite({ ...base, inviterRole: null })).toEqual({ ok: false, code: "NOT_FOUND" });
    expect(canInvite({ ...base, areFriends: false })).toEqual({ ok: false, code: "NOT_FRIENDS" });
    expect(canInvite({ ...base, inviteeIsMember: true })).toEqual({ ok: false, code: "ALREADY_MEMBER" });
    expect(canInvite({ ...base, alreadyInvited: true })).toEqual({ ok: false, code: "ALREADY_INVITED" });
    expect(canInvite({ ...base, memberCount: 100 })).toEqual({ ok: false, code: "GROUP_FULL" });
  });
});

describe("channels", () => {
  it("keeps the last text channel", () => {
    expect(canDeleteChannel({ type: "TEXT" }, 1)).toEqual({ ok: false, code: "LAST_TEXT_CHANNEL" });
    expect(canDeleteChannel({ type: "TEXT" }, 2)).toEqual({ ok: true });
    expect(canDeleteChannel({ type: "VOICE" }, 1)).toEqual({ ok: true });
  });
});
