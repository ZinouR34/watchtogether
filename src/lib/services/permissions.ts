/**
 * Pure authorization rules for rooms. No I/O — every decision the services make
 * about "who can do what" is expressed here so it can be unit tested exhaustively.
 */
import type { ErrorCode } from "@/lib/errors";

export type RoomStatusValue = "ACTIVE" | "CLOSED" | "EXPIRED";
export type RoleValue = "HOST" | "VIEWER";

export type RoomPolicyView = {
  hostId: string;
  status: RoomStatusValue;
  expiresAt: Date;
  isPrivate: boolean;
  maxParticipants: number;
  allowChat: boolean;
  allowViewerMic: boolean;
};

export type MembershipView = {
  role: RoleValue;
  canSpeak: boolean;
  removedAt: Date | null;
} | null;

export type Decision = { ok: true } | { ok: false; code: ErrorCode };

const allow: Decision = { ok: true };
const deny = (code: ErrorCode): Decision => ({ ok: false, code });

/** Status taking the expiry timestamp into account (rows are expired lazily). */
export function effectiveStatus(room: Pick<RoomPolicyView, "status" | "expiresAt">, now: Date): RoomStatusValue {
  if (room.status === "ACTIVE" && room.expiresAt.getTime() <= now.getTime()) return "EXPIRED";
  return room.status;
}

function statusDecision(room: RoomPolicyView, now: Date): Decision {
  const status = effectiveStatus(room, now);
  if (status === "CLOSED") return deny("ROOM_CLOSED");
  if (status === "EXPIRED") return deny("ROOM_EXPIRED");
  return allow;
}

/** Can this user enter the room page / get a media token? */
export function canAccessRoom(room: RoomPolicyView, membership: MembershipView, userId: string, now: Date): Decision {
  if (room.hostId === userId) return statusDecision(room, now);
  if (!membership) return deny(room.isPrivate ? "NOT_FOUND" : "FORBIDDEN");
  if (membership.removedAt) return deny("REMOVED_FROM_ROOM");
  return statusDecision(room, now);
}

/**
 * Can this user become a member? `viaInvite` = they presented the secret invite code.
 * Public (non-private) rooms can also be joined from the room URL by any signed-in user.
 */
export function canJoinRoom(
  room: RoomPolicyView,
  membership: MembershipView,
  userId: string,
  now: Date,
  viaInvite: boolean,
): Decision {
  if (room.hostId === userId) return statusDecision(room, now);
  if (membership?.removedAt) return deny("REMOVED_FROM_ROOM");
  if (!membership && room.isPrivate && !viaInvite) return deny("NOT_FOUND");
  return statusDecision(room, now);
}

/** Host-only management actions (settings, invite reset, kick, mute, close). */
export function canManageRoom(room: RoomPolicyView, userId: string, now: Date): Decision {
  if (room.hostId !== userId) return deny("HOST_ONLY");
  return statusDecision(room, now);
}

export function canPostMessage(room: RoomPolicyView, membership: MembershipView, userId: string, now: Date): Decision {
  const access = canAccessRoom(room, membership, userId, now);
  if (!access.ok) return access;
  if (room.hostId !== userId && !room.allowChat) return deny("CHAT_DISABLED");
  return allow;
}

/** Only hosts may publish screen share video/audio. */
export function canPublishScreen(role: RoleValue): boolean {
  return role === "HOST";
}

export function canUseMicrophone(room: Pick<RoomPolicyView, "allowViewerMic">, membership: MembershipView): boolean {
  if (!membership || membership.removedAt) return false;
  if (membership.role === "HOST") return true;
  return room.allowViewerMic && membership.canSpeak;
}

/**
 * Capacity check for a viewer about to connect. `connectedViewers` must exclude
 * the host and the requesting user (reconnecting users never count against themselves).
 */
export function hasCapacity(connectedViewers: number, maxParticipants: number): boolean {
  return connectedViewers < maxParticipants;
}
