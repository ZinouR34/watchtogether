import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { avatarFor } from "@/lib/avatar";
import { DATA_TOPIC, MAX_ACTIVE_ROOMS_PER_HOST } from "@/lib/constants";
import { db } from "@/lib/db/client";
import { getEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { buildInviteUrl } from "@/lib/http";
import { getMediaGateway } from "@/lib/livekit/gateway";
import { createParticipantToken } from "@/lib/livekit/tokens";
import { enforceRateLimit, LIMITS } from "@/lib/rate-limit";
import type { CreateRoomInput, UpdateRoomInput } from "@/lib/validation/room";
import type {
  JoinPreviewDto,
  ParticipantDto,
  RoomDetailsDto,
  RoomEventDto,
  RoomListItemDto,
  RoomSettingsDto,
  TokenResponseDto,
} from "@/types/api";
import { generateInviteCode } from "./ids";
import {
  canAccessRoom,
  canJoinRoom,
  canManageRoom,
  effectiveStatus,
  hasCapacity,
  type Decision,
  type MembershipView,
} from "./permissions";

type Actor = { id: string; name: string; avatar: string | null };

const roomSelect = {
  id: true,
  name: true,
  hostId: true,
  inviteCode: true,
  isPrivate: true,
  maxParticipants: true,
  status: true,
  allowChat: true,
  allowViewerMic: true,
  createdAt: true,
  expiresAt: true,
  host: { select: { id: true, name: true, avatar: true } },
} satisfies Prisma.RoomSelect;

type RoomRow = Prisma.RoomGetPayload<{ select: typeof roomSelect }>;

const membershipSelect = { role: true, canSpeak: true, removedAt: true } satisfies Prisma.RoomParticipantSelect;

/* ------------------------------------------------------------------------ */
/* Helpers                                                                  */
/* ------------------------------------------------------------------------ */

export function toSettingsDto(room: RoomRow, now = new Date()): RoomSettingsDto {
  return {
    id: room.id,
    name: room.name,
    isPrivate: room.isPrivate,
    maxParticipants: room.maxParticipants,
    allowChat: room.allowChat,
    allowViewerMic: room.allowViewerMic,
    status: effectiveStatus(room, now),
    expiresAt: room.expiresAt.toISOString(),
    createdAt: room.createdAt.toISOString(),
  };
}

function hostSummary(room: RoomRow) {
  return { id: room.host.id, name: room.host.name, avatar: avatarFor(room.host.id, room.host.avatar) };
}

async function loadRoom(where: Prisma.RoomWhereUniqueInput, userId: string) {
  const room = await db.room.findUnique({
    where,
    select: { ...roomSelect, participants: { where: { userId }, select: membershipSelect } },
  });
  if (!room) return null;
  const { participants, ...rest } = room;
  return { room: rest as RoomRow, membership: (participants[0] ?? null) as MembershipView };
}

async function loadRoomOrThrow(roomId: string, userId: string) {
  const loaded = await loadRoom({ id: roomId }, userId);
  if (!loaded) throw new AppError("NOT_FOUND");
  return loaded;
}

/** Persist lazily-detected expiry and tear down the SFU room. */
async function markExpired(room: RoomRow) {
  const { count } = await db.room.updateMany({ where: { id: room.id, status: "ACTIVE" }, data: { status: "EXPIRED" } });
  if (count > 0) await endMediaRoom(room.id, "expired");
}

async function assertDecision(decision: Decision, room: RoomRow) {
  if (decision.ok) return;
  if (decision.code === "ROOM_EXPIRED" && room.status === "ACTIVE") await markExpired(room);
  throw new AppError(decision.code);
}

async function broadcastRoomEvent(roomId: string, event: RoomEventDto) {
  try {
    await getMediaGateway().broadcast(roomId, DATA_TOPIC.room, event);
  } catch (error) {
    console.warn("[rooms] broadcast failed", event.type, error);
  }
}

/** Notify connected clients, then delete the SFU room (disconnects everyone). */
export async function endMediaRoom(roomId: string, reason: "closed" | "expired") {
  await broadcastRoomEvent(roomId, { type: "room.ended", reason });
  try {
    await getMediaGateway().deleteRoom(roomId);
  } catch (error) {
    console.warn("[rooms] failed to delete media room", roomId, error);
  }
}

/* ------------------------------------------------------------------------ */
/* Queries                                                                  */
/* ------------------------------------------------------------------------ */

export async function createRoom(actor: Actor, input: CreateRoomInput): Promise<RoomDetailsDto> {
  await enforceRateLimit(`room:create:${actor.id}`, LIMITS.roomCreatePerUser.limit, LIMITS.roomCreatePerUser.windowMs);
  const now = new Date();

  const activeCount = await db.room.count({
    where: { hostId: actor.id, status: "ACTIVE", expiresAt: { gt: now } },
  });
  if (activeCount >= MAX_ACTIVE_ROOMS_PER_HOST) throw new AppError("ROOM_LIMIT_REACHED");

  const room = await db.room.create({
    data: {
      name: input.name,
      hostId: actor.id,
      inviteCode: generateInviteCode(),
      isPrivate: input.isPrivate,
      maxParticipants: input.maxParticipants,
      expiresAt: new Date(now.getTime() + input.durationHours * 60 * 60 * 1000),
      participants: { create: { userId: actor.id, role: "HOST" } },
    },
    select: roomSelect,
  });

  return {
    ...toSettingsDto(room, now),
    host: hostSummary(room),
    inviteUrl: buildInviteUrl(room.inviteCode),
    me: { id: actor.id, role: "HOST", canSpeak: true },
  };
}

export async function listRoomsForUser(userId: string): Promise<RoomListItemDto[]> {
  const now = new Date();
  const memberships = await db.roomParticipant.findMany({
    where: { userId, removedAt: null },
    orderBy: { room: { createdAt: "desc" } },
    take: 50,
    select: { role: true, room: { select: roomSelect } },
  });

  const activeIds = memberships
    .filter((m) => effectiveStatus(m.room, now) === "ACTIVE")
    .map((m) => m.room.id);
  let counts: Map<string, number> | null = null;
  try {
    counts = await getMediaGateway().countParticipants(activeIds);
  } catch {
    counts = null; // media server down: show rooms without live counts
  }

  return memberships.map(({ role, room }) => ({
    ...toSettingsDto(room, now),
    role,
    host: hostSummary(room),
    onlineCount: counts ? (counts.get(room.id) ?? 0) : null,
  }));
}

export async function getRoomDetails(actor: Actor, roomId: string): Promise<RoomDetailsDto> {
  const now = new Date();
  const { room, membership } = await loadRoomOrThrow(roomId, actor.id);
  await assertDecision(canAccessRoom(room, membership, actor.id, now), room);
  const isHost = room.hostId === actor.id;
  return {
    ...toSettingsDto(room, now),
    host: hostSummary(room),
    inviteUrl: isHost ? buildInviteUrl(room.inviteCode) : undefined,
    me: { id: actor.id, role: isHost ? "HOST" : "VIEWER", canSpeak: isHost || (membership?.canSpeak ?? true) },
  };
}

async function buildPreview(room: RoomRow, membership: MembershipView, userId: string): Promise<JoinPreviewDto> {
  const now = new Date();
  let onlineViewers: number | null = null;
  const status = effectiveStatus(room, now);
  if (status === "ACTIVE") {
    try {
      const participants = await getMediaGateway().listParticipants(room.id);
      onlineViewers = participants.filter((p) => p.identity !== room.hostId).length;
    } catch {
      onlineViewers = null;
    }
  }
  return {
    roomId: room.id,
    name: room.name,
    host: hostSummary(room),
    status,
    maxParticipants: room.maxParticipants,
    onlineViewers,
    isMember: !!membership && !membership.removedAt,
    isHost: room.hostId === userId,
    isRemoved: !!membership?.removedAt,
  };
}

/** Preview shown on /join/[code]. Throws INVITE_INVALID for unknown/revoked codes. */
export async function getInvitePreview(actor: Actor, inviteCode: string): Promise<JoinPreviewDto> {
  const loaded = await loadRoom({ inviteCode }, actor.id);
  if (!loaded) throw new AppError("INVITE_INVALID");
  return buildPreview(loaded.room, loaded.membership, actor.id);
}

/** Preview for non-private rooms opened by URL. Private rooms stay invisible (404). */
export async function getPublicRoomPreview(actor: Actor, roomId: string): Promise<JoinPreviewDto> {
  const loaded = await loadRoom({ id: roomId }, actor.id);
  if (!loaded || (loaded.room.isPrivate && !loaded.membership && loaded.room.hostId !== actor.id)) {
    throw new AppError("NOT_FOUND");
  }
  return buildPreview(loaded.room, loaded.membership, actor.id);
}

/* ------------------------------------------------------------------------ */
/* Membership                                                               */
/* ------------------------------------------------------------------------ */

export async function joinRoom(
  actor: Actor,
  target: { inviteCode: string } | { roomId: string },
): Promise<{ roomId: string }> {
  await enforceRateLimit(`room:join:${actor.id}`, LIMITS.roomJoinPerUser.limit, LIMITS.roomJoinPerUser.windowMs);
  const now = new Date();
  const viaInvite = "inviteCode" in target;
  const loaded = await loadRoom(viaInvite ? { inviteCode: target.inviteCode } : { id: target.roomId }, actor.id);
  if (!loaded) throw new AppError(viaInvite ? "INVITE_INVALID" : "NOT_FOUND");
  const { room, membership } = loaded;

  await assertDecision(canJoinRoom(room, membership, actor.id, now, viaInvite), room);

  if (room.hostId === actor.id || membership) return { roomId: room.id };

  // Capacity pre-check against live SFU presence. If the media server is down we
  // still grant membership; the token endpoint re-checks capacity before connecting.
  try {
    const participants = await getMediaGateway().listParticipants(room.id);
    const viewers = participants.filter((p) => p.identity !== room.hostId && p.identity !== actor.id).length;
    if (!hasCapacity(viewers, room.maxParticipants)) throw new AppError("ROOM_FULL");
  } catch (error) {
    if (error instanceof AppError && error.code === "ROOM_FULL") throw error;
  }

  await db.roomParticipant.upsert({
    where: { roomId_userId: { roomId: room.id, userId: actor.id } },
    create: { roomId: room.id, userId: actor.id, role: "VIEWER" },
    update: {},
  });
  await broadcastRoomEvent(room.id, { type: "participants.changed" });
  return { roomId: room.id };
}

export async function leaveRoom(actor: Actor, roomId: string): Promise<void> {
  const membership = await db.roomParticipant.findUnique({
    where: { roomId_userId: { roomId, userId: actor.id } },
    select: { id: true },
  });
  if (!membership) throw new AppError("NOT_FOUND");
  await db.roomParticipant.update({ where: { id: membership.id }, data: { leftAt: new Date() } });
  try {
    await getMediaGateway().removeParticipant(roomId, actor.id);
  } catch {
    // Client disconnects itself anyway; SFU removal is best-effort.
  }
}

/** Issue a LiveKit access token after verifying membership, room state and capacity. */
export async function issueMediaToken(actor: Actor, roomId: string): Promise<TokenResponseDto> {
  await enforceRateLimit(`lk:token:${actor.id}`, LIMITS.tokenPerUser.limit, LIMITS.tokenPerUser.windowMs);
  const now = new Date();
  const { room, membership } = await loadRoomOrThrow(roomId, actor.id);
  await assertDecision(canAccessRoom(room, membership, actor.id, now), room);

  const role = room.hostId === actor.id ? "HOST" : "VIEWER";
  const media = getMediaGateway();

  if (role === "VIEWER") {
    const participants = await media.listParticipants(room.id);
    const viewers = participants.filter((p) => p.identity !== room.hostId && p.identity !== actor.id).length;
    if (!hasCapacity(viewers, room.maxParticipants)) throw new AppError("ROOM_FULL");
  }

  await media.ensureRoom(room.id);

  const env = getEnv();
  const token = await createParticipantToken({
    apiKey: env.LIVEKIT_API_KEY,
    apiSecret: env.LIVEKIT_API_SECRET,
    roomId: room.id,
    identity: actor.id,
    name: actor.name,
    metadata: { role, avatar: avatarFor(actor.id, actor.avatar) },
    permissions: { role, canSpeak: membership?.canSpeak ?? true, allowViewerMic: room.allowViewerMic },
  });

  await db.roomParticipant.upsert({
    where: { roomId_userId: { roomId: room.id, userId: actor.id } },
    create: { roomId: room.id, userId: actor.id, role },
    update: { leftAt: null },
  });

  return { token, serverUrl: env.NEXT_PUBLIC_LIVEKIT_URL, identity: actor.id, role };
}

export async function listParticipants(actor: Actor, roomId: string): Promise<ParticipantDto[]> {
  const now = new Date();
  const { room, membership } = await loadRoomOrThrow(roomId, actor.id);
  await assertDecision(canAccessRoom(room, membership, actor.id, now), room);

  const members = await db.roomParticipant.findMany({
    where: { roomId, removedAt: null },
    select: {
      role: true,
      canSpeak: true,
      joinedAt: true,
      user: { select: { id: true, name: true, avatar: true } },
    },
    take: 200,
  });

  let online = new Set<string>();
  try {
    online = new Set((await getMediaGateway().listParticipants(roomId)).map((p) => p.identity));
  } catch {
    // presence unavailable
  }

  return members
    .map((m) => ({
      userId: m.user.id,
      name: m.user.name,
      avatar: avatarFor(m.user.id, m.user.avatar),
      role: m.role,
      canSpeak: m.role === "HOST" ? true : m.canSpeak,
      online: online.has(m.user.id),
      joinedAt: m.joinedAt.toISOString(),
    }))
    .sort((a, b) => {
      if (a.role !== b.role) return a.role === "HOST" ? -1 : 1;
      if (a.online !== b.online) return a.online ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
}

/* ------------------------------------------------------------------------ */
/* Host actions                                                             */
/* ------------------------------------------------------------------------ */

async function loadForHost(actor: Actor, roomId: string) {
  await enforceRateLimit(`host:${actor.id}`, LIMITS.hostActionPerUser.limit, LIMITS.hostActionPerUser.windowMs);
  const { room } = await loadRoomOrThrow(roomId, actor.id);
  if (room.hostId !== actor.id) {
    // Do not reveal private rooms to non-members.
    const member = await db.roomParticipant.findUnique({
      where: { roomId_userId: { roomId, userId: actor.id } },
      select: { id: true },
    });
    throw new AppError(member || !room.isPrivate ? "HOST_ONLY" : "NOT_FOUND");
  }
  await assertDecision(canManageRoom(room, actor.id, new Date()), room);
  return room;
}

export async function updateRoomSettings(actor: Actor, roomId: string, patch: UpdateRoomInput): Promise<RoomSettingsDto> {
  const room = await loadForHost(actor, roomId);
  const updated = await db.room.update({ where: { id: room.id }, data: patch, select: roomSelect });
  const settings = toSettingsDto(updated);

  if (patch.allowViewerMic !== undefined && patch.allowViewerMic !== room.allowViewerMic) {
    await syncViewerMicPermissions(updated);
  }
  await broadcastRoomEvent(room.id, { type: "room.updated", room: settings });
  return settings;
}

async function syncViewerMicPermissions(room: RoomRow) {
  const media = getMediaGateway();
  let connected: Set<string>;
  try {
    connected = new Set((await media.listParticipants(room.id)).map((p) => p.identity));
  } catch {
    return; // nobody can be connected if the SFU is unreachable; new tokens carry the new grant
  }
  const viewers = await db.roomParticipant.findMany({
    where: { roomId: room.id, role: "VIEWER", removedAt: null },
    select: { userId: true, canSpeak: true },
  });
  await Promise.all(
    viewers
      .filter((v) => connected.has(v.userId))
      .map(async (v) => {
        await media.updatePublishPermissions(room.id, v.userId, {
          role: "VIEWER",
          canSpeak: v.canSpeak,
          allowViewerMic: room.allowViewerMic,
        });
        if (!room.allowViewerMic) await media.muteMicrophone(room.id, v.userId);
      }),
  );
}

export async function regenerateInvite(actor: Actor, roomId: string): Promise<{ inviteUrl: string }> {
  const room = await loadForHost(actor, roomId);
  const updated = await db.room.update({
    where: { id: room.id },
    data: { inviteCode: generateInviteCode() },
    select: { inviteCode: true },
  });
  return { inviteUrl: buildInviteUrl(updated.inviteCode) };
}

export async function closeRoom(actor: Actor, roomId: string): Promise<void> {
  const room = await loadForHost(actor, roomId);
  await db.room.update({ where: { id: room.id }, data: { status: "CLOSED", closedAt: new Date() } });
  await endMediaRoom(room.id, "closed");
}

async function loadTargetViewer(roomId: string, targetUserId: string) {
  const target = await db.roomParticipant.findUnique({
    where: { roomId_userId: { roomId, userId: targetUserId } },
    select: { id: true, role: true, removedAt: true, canSpeak: true },
  });
  if (!target || target.removedAt) throw new AppError("NOT_FOUND");
  if (target.role === "HOST") throw new AppError("FORBIDDEN", { message: "The host cannot be moderated." });
  return target;
}

export async function removeParticipant(actor: Actor, roomId: string, targetUserId: string): Promise<void> {
  await loadForHost(actor, roomId);
  const target = await loadTargetViewer(roomId, targetUserId);
  const now = new Date();
  await db.roomParticipant.update({ where: { id: target.id }, data: { removedAt: now, leftAt: now } });
  await broadcastRoomEvent(roomId, { type: "participant.removed", userId: targetUserId });
  await getMediaGateway().removeParticipant(roomId, targetUserId);
}

export async function setParticipantMicrophone(
  actor: Actor,
  roomId: string,
  targetUserId: string,
  canSpeak: boolean,
): Promise<void> {
  const room = await loadForHost(actor, roomId);
  const target = await loadTargetViewer(roomId, targetUserId);
  await db.roomParticipant.update({ where: { id: target.id }, data: { canSpeak } });
  const media = getMediaGateway();
  await media.updatePublishPermissions(roomId, targetUserId, {
    role: "VIEWER",
    canSpeak,
    allowViewerMic: room.allowViewerMic,
  });
  if (!canSpeak) await media.muteMicrophone(roomId, targetUserId);
  await broadcastRoomEvent(roomId, { type: "participant.updated", userId: targetUserId, canSpeak });
}
