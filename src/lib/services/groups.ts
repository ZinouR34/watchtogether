import "server-only";
import { avatarFor } from "@/lib/avatar";
import {
  DEFAULT_TEXT_CHANNEL,
  DEFAULT_VOICE_CHANNEL,
  MAX_CHANNELS_PER_GROUP,
  MAX_GROUPS_PER_USER,
} from "@/lib/constants";
import { db } from "@/lib/db/client";
import { AppError } from "@/lib/errors";
import { getMediaGateway } from "@/lib/livekit/gateway";
import { enforceRateLimit, LIMITS } from "@/lib/rate-limit";
import { hub } from "@/lib/realtime/hub";
import {
  createChannelSchema,
  type CreateChannelInput,
  type CreateGroupInput,
  type UpdateGroupInput,
} from "@/lib/validation/social";
import type { ChannelDto, GroupDetailsDto, GroupRoleDto, GroupSummaryDto } from "@/types/api";
import { groupMemberIds, publish, publishToGroup } from "./audience";
import {
  canDeleteChannel,
  canLeaveGroup,
  canManageGroup,
  canRemoveMember,
  canUseGroup,
  type Decision,
  type MembershipRole,
} from "./permissions";
import { toUserDto, userSelect } from "./users";
import { evictFromVoice } from "./voice";

type Actor = { id: string };

const channelSelect = { id: true, groupId: true, name: true, type: true, position: true } as const;
const channelOrder = [{ position: "asc" as const }, { createdAt: "asc" as const }];

function assertDecision(decision: Decision) {
  if (!decision.ok) throw new AppError(decision.code);
}

function toChannelDto(row: { id: string; groupId: string; name: string; type: "TEXT" | "VOICE"; position: number }): ChannelDto {
  return { id: row.id, groupId: row.groupId, name: row.name, type: row.type, position: row.position };
}

function toGroupSummary(
  group: { id: string; name: string; icon: string | null; ownerId: string; channels: Parameters<typeof toChannelDto>[0][] },
  role: GroupRoleDto,
): GroupSummaryDto {
  return {
    id: group.id,
    name: group.name,
    icon: avatarFor(group.id, group.icon),
    ownerId: group.ownerId,
    role,
    channels: group.channels.map(toChannelDto),
  };
}

export async function membershipRole(groupId: string, userId: string): Promise<MembershipRole> {
  const row = await db.groupMember.findUnique({ where: { groupId_userId: { groupId, userId } }, select: { role: true } });
  return row?.role ?? null;
}

async function loadChannel(channelId: string, userId: string) {
  const channel = await db.channel.findUnique({
    where: { id: channelId },
    select: { ...channelSelect, group: { select: { members: { where: { userId }, select: { role: true } } } } },
  });
  if (!channel) throw new AppError("NOT_FOUND");
  return { channel, role: (channel.group.members[0]?.role ?? null) as MembershipRole };
}

/** Every group the user belongs to, with its channels (the sidebar). */
export async function listGroupsFor(userId: string): Promise<GroupSummaryDto[]> {
  const rows = await db.groupMember.findMany({
    where: { userId },
    orderBy: { joinedAt: "asc" },
    select: {
      role: true,
      group: {
        select: { id: true, name: true, icon: true, ownerId: true, channels: { select: channelSelect, orderBy: channelOrder } },
      },
    },
  });
  return rows.map((r) => toGroupSummary(r.group, r.role));
}

export async function getGroupDetails(actor: Actor, groupId: string): Promise<GroupDetailsDto> {
  const group = await db.group.findUnique({
    where: { id: groupId },
    select: {
      id: true,
      name: true,
      icon: true,
      ownerId: true,
      channels: { select: channelSelect, orderBy: channelOrder },
      members: { select: { role: true, joinedAt: true, user: { select: userSelect } }, orderBy: { joinedAt: "asc" } },
      invites: { select: { inviteeId: true } },
    },
  });
  const me = group?.members.find((m) => m.user.id === actor.id);
  if (!group || !me) throw new AppError("NOT_FOUND");
  const members = group.members
    .map((m) => ({ user: toUserDto(m.user), role: m.role, joinedAt: m.joinedAt.toISOString() }))
    .sort((a, b) => (a.role === b.role ? 0 : a.role === "OWNER" ? -1 : 1));
  return {
    ...toGroupSummary(group, me.role),
    members,
    invitedUserIds: group.invites.map((i) => i.inviteeId),
    online: members.map((m) => m.user.id).filter((id) => hub.isOnline(id)),
  };
}

/** New group: the creator owns it, with a #general text and a General voice channel. */
export async function createGroup(actor: Actor, input: CreateGroupInput): Promise<GroupSummaryDto> {
  await enforceRateLimit(`group-create:${actor.id}`, LIMITS.groupCreatePerUser.limit, LIMITS.groupCreatePerUser.windowMs);
  if ((await db.groupMember.count({ where: { userId: actor.id } })) >= MAX_GROUPS_PER_USER) {
    throw new AppError("GROUP_LIMIT_REACHED");
  }
  const group = await db.group.create({
    data: {
      name: input.name,
      icon: input.icon,
      ownerId: actor.id,
      members: { create: { userId: actor.id, role: "OWNER" } },
      channels: {
        create: [
          { name: DEFAULT_TEXT_CHANNEL, type: "TEXT", position: 0 },
          { name: DEFAULT_VOICE_CHANNEL, type: "VOICE", position: 0 },
        ],
      },
    },
    select: { id: true, name: true, icon: true, ownerId: true, channels: { select: channelSelect, orderBy: channelOrder } },
  });
  publish([actor.id], { type: "groups.changed" });
  return toGroupSummary(group, "OWNER");
}

export async function updateGroup(actor: Actor, groupId: string, input: UpdateGroupInput) {
  assertDecision(canManageGroup(await membershipRole(groupId, actor.id)));
  await enforceRateLimit(`group-action:${actor.id}`, LIMITS.groupActionPerUser.limit, LIMITS.groupActionPerUser.windowMs);
  await db.group.update({ where: { id: groupId }, data: { name: input.name, icon: input.icon } });
  await publishToGroup(groupId, { type: "groups.changed" });
}

export async function deleteGroup(actor: Actor, groupId: string) {
  assertDecision(canManageGroup(await membershipRole(groupId, actor.id)));
  const [members, invitees, voiceChannels] = await Promise.all([
    groupMemberIds(groupId),
    db.groupInvite.findMany({ where: { groupId }, select: { inviteeId: true } }),
    db.channel.findMany({ where: { groupId, type: "VOICE" }, select: { id: true } }),
  ]);
  await db.group.delete({ where: { id: groupId } });

  await evictFromVoice(hub.clearVoiceWhere((e) => e.groupId === groupId), { notifyGroup: false });
  await Promise.allSettled(voiceChannels.map((c) => getMediaGateway().deleteRoom(c.id)));
  publish(members, { type: "group.removed", groupId, reason: "deleted" });
  publish(
    invitees.map((i) => i.inviteeId),
    { type: "invites.changed" },
  );
}

export async function leaveGroup(actor: Actor, groupId: string) {
  assertDecision(canLeaveGroup(await membershipRole(groupId, actor.id)));
  await db.groupMember.delete({ where: { groupId_userId: { groupId, userId: actor.id } } });
  await evictFromVoice(
    hub.clearVoiceWhere((e) => e.groupId === groupId && e.user.id === actor.id),
    { notifyGroup: true },
  );
  publish([actor.id], { type: "group.removed", groupId, reason: "left" });
  await publishToGroup(groupId, { type: "group.members.changed", groupId });
}

export async function removeMember(actor: Actor, groupId: string, userId: string) {
  const [actorRole, targetRole] = await Promise.all([membershipRole(groupId, actor.id), membershipRole(groupId, userId)]);
  assertDecision(canRemoveMember(actorRole, actor.id, userId, targetRole));
  await db.groupMember.delete({ where: { groupId_userId: { groupId, userId } } });
  await evictFromVoice(
    hub.clearVoiceWhere((e) => e.groupId === groupId && e.user.id === userId),
    { notifyGroup: true },
  );
  publish([userId], { type: "group.removed", groupId, reason: "kicked" });
  await publishToGroup(groupId, { type: "group.members.changed", groupId });
}

// --- channels ------------------------------------------------------------------

export async function createChannel(actor: Actor, groupId: string, input: CreateChannelInput): Promise<ChannelDto> {
  assertDecision(canManageGroup(await membershipRole(groupId, actor.id)));
  await enforceRateLimit(`group-action:${actor.id}`, LIMITS.groupActionPerUser.limit, LIMITS.groupActionPerUser.windowMs);
  const [count, last] = await Promise.all([
    db.channel.count({ where: { groupId } }),
    db.channel.findFirst({ where: { groupId, type: input.type }, orderBy: { position: "desc" }, select: { position: true } }),
  ]);
  if (count >= MAX_CHANNELS_PER_GROUP) throw new AppError("CHANNEL_LIMIT_REACHED");
  const channel = await db.channel.create({
    data: { groupId, name: input.name, type: input.type, position: (last?.position ?? -1) + 1 },
    select: channelSelect,
  });
  await publishToGroup(groupId, { type: "groups.changed" });
  return toChannelDto(channel);
}

export async function renameChannel(actor: Actor, channelId: string, rawName: string) {
  const { channel, role } = await loadChannel(channelId, actor.id);
  if (!role) throw new AppError("NOT_FOUND");
  assertDecision(canManageGroup(role));
  const { name } = createChannelSchema.parse({ name: rawName, type: channel.type });
  await db.channel.update({ where: { id: channelId }, data: { name } });
  await publishToGroup(channel.groupId, { type: "groups.changed" });
}

export async function deleteChannel(actor: Actor, channelId: string) {
  const { channel, role } = await loadChannel(channelId, actor.id);
  if (!role) throw new AppError("NOT_FOUND");
  assertDecision(canManageGroup(role));
  const textChannels = await db.channel.count({ where: { groupId: channel.groupId, type: "TEXT" } });
  assertDecision(canDeleteChannel(channel, textChannels));
  await db.channel.delete({ where: { id: channelId } });
  if (channel.type === "VOICE") {
    await evictFromVoice(hub.clearVoiceWhere((e) => e.channelId === channelId), { notifyGroup: false });
    await getMediaGateway().deleteRoom(channelId).catch(() => undefined);
  }
  await publishToGroup(channel.groupId, { type: "groups.changed" });
}

/** Read access to a channel for any group member (text history, voice token). */
export async function requireChannelAccess(channelId: string, userId: string) {
  const { channel, role } = await loadChannel(channelId, userId);
  assertDecision(canUseGroup(role));
  return channel;
}
