/**
 * Pure rules for friends, groups and channels. No I/O — the decisions the
 * services make about "who can do what" live here so they can be unit tested.
 */
import type { ErrorCode } from "@/lib/errors";

export type Decision = { ok: true } | { ok: false; code: ErrorCode };

const allow: Decision = { ok: true };
const deny = (code: ErrorCode): Decision => ({ ok: false, code });

/** One friendship row per pair of people, whichever of them asked first. */
export function pairKey(a: string, b: string): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

export type ExistingFriendship = { requesterId: string; status: "PENDING" | "ACCEPTED" } | null;

/**
 * What "add <user> as a friend" does, given any existing row for the pair:
 * create a request, accept theirs (they already asked us), or refuse.
 */
export function friendRequestAction(
  actorId: string,
  targetId: string,
  existing: ExistingFriendship,
): { ok: true; action: "create" | "accept" } | { ok: false; code: ErrorCode } {
  if (actorId === targetId) return { ok: false, code: "CANNOT_FRIEND_SELF" };
  if (!existing) return { ok: true, action: "create" };
  if (existing.status === "ACCEPTED") return { ok: false, code: "ALREADY_FRIENDS" };
  if (existing.requesterId === actorId) return { ok: false, code: "REQUEST_ALREADY_SENT" };
  return { ok: true, action: "accept" };
}

export type MembershipRole = "OWNER" | "MEMBER" | null;

/** Read the group, post in its channels, join its voice channels, invite friends. */
export function canUseGroup(role: MembershipRole): Decision {
  return role ? allow : deny("NOT_FOUND");
}

/** Rename/delete the group, manage channels, remove members. */
export function canManageGroup(role: MembershipRole): Decision {
  if (!role) return deny("NOT_FOUND");
  return role === "OWNER" ? allow : deny("OWNER_ONLY");
}

/** The owner can't simply walk away from a group; they delete it instead. */
export function canLeaveGroup(role: MembershipRole): Decision {
  if (!role) return deny("NOT_FOUND");
  return role === "OWNER" ? deny("OWNER_CANNOT_LEAVE") : allow;
}

export function canRemoveMember(actorRole: MembershipRole, actorId: string, targetId: string, targetRole: MembershipRole): Decision {
  const manage = canManageGroup(actorRole);
  if (!manage.ok) return manage;
  if (!targetRole) return deny("NOT_FOUND");
  if (actorId === targetId || targetRole === "OWNER") return deny("FORBIDDEN");
  return allow;
}

/** Inviting needs friendship: you can only bring people you know into a group. */
export function canInvite(input: {
  inviterRole: MembershipRole;
  areFriends: boolean;
  inviteeIsMember: boolean;
  alreadyInvited: boolean;
  memberCount: number;
  maxMembers: number;
}): Decision {
  if (!input.inviterRole) return deny("NOT_FOUND");
  if (!input.areFriends) return deny("NOT_FRIENDS");
  if (input.inviteeIsMember) return deny("ALREADY_MEMBER");
  if (input.alreadyInvited) return deny("ALREADY_INVITED");
  if (input.memberCount >= input.maxMembers) return deny("GROUP_FULL");
  return allow;
}

/** A group always keeps at least one text channel. */
export function canDeleteChannel(channel: { type: "TEXT" | "VOICE" }, textChannelCount: number): Decision {
  if (channel.type === "TEXT" && textChannelCount <= 1) return deny("LAST_TEXT_CHANNEL");
  return allow;
}
