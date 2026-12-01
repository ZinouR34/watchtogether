import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { avatarFor } from "@/lib/avatar";
import { MAX_GROUP_MEMBERS, MAX_GROUPS_PER_USER } from "@/lib/constants";
import { db } from "@/lib/db/client";
import { AppError } from "@/lib/errors";
import { enforceRateLimit, LIMITS } from "@/lib/rate-limit";
import type { GroupInviteDto } from "@/types/api";
import { publish, publishToGroup } from "./audience";
import { areFriends } from "./friends";
import { membershipRole } from "./groups";
import { canInvite } from "./permissions";
import { toUserDto, userSelect } from "./users";

type Actor = { id: string };

/** Group invitations waiting for this user's answer. */
export async function listInvites(userId: string): Promise<GroupInviteDto[]> {
  const rows = await db.groupInvite.findMany({
    where: { inviteeId: userId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      createdAt: true,
      inviter: { select: userSelect },
      group: { select: { id: true, name: true, icon: true, _count: { select: { members: true } } } },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    createdAt: r.createdAt.toISOString(),
    inviter: toUserDto(r.inviter),
    group: { id: r.group.id, name: r.group.name, icon: avatarFor(r.group.id, r.group.icon), memberCount: r.group._count.members },
  }));
}

/** Any member can invite one of their friends; the friend accepts or declines. */
export async function inviteFriend(actor: Actor, groupId: string, inviteeId: string) {
  await enforceRateLimit(`invite:${actor.id}`, LIMITS.invitePerUser.limit, LIMITS.invitePerUser.windowMs);
  const [inviterRole, inviteeRole, friends, existing, memberCount] = await Promise.all([
    membershipRole(groupId, actor.id),
    membershipRole(groupId, inviteeId),
    areFriends(actor.id, inviteeId),
    db.groupInvite.findUnique({ where: { groupId_inviteeId: { groupId, inviteeId } }, select: { id: true } }),
    db.groupMember.count({ where: { groupId } }),
  ]);
  const decision = canInvite({
    inviterRole,
    areFriends: friends,
    inviteeIsMember: inviteeRole !== null,
    alreadyInvited: !!existing,
    memberCount,
    maxMembers: MAX_GROUP_MEMBERS,
  });
  if (!decision.ok) throw new AppError(decision.code);

  try {
    await db.groupInvite.create({ data: { groupId, inviterId: actor.id, inviteeId } });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new AppError("ALREADY_INVITED");
    throw error;
  }
  publish([inviteeId], { type: "invites.changed" });
  await publishToGroup(groupId, { type: "group.members.changed", groupId });
}

export async function acceptInvite(actor: Actor, inviteId: string): Promise<{ groupId: string }> {
  const invite = await db.groupInvite.findUnique({ where: { id: inviteId }, select: { groupId: true, inviteeId: true } });
  if (!invite || invite.inviteeId !== actor.id) throw new AppError("NOT_FOUND");
  const [memberCount, myGroups] = await Promise.all([
    db.groupMember.count({ where: { groupId: invite.groupId } }),
    db.groupMember.count({ where: { userId: actor.id } }),
  ]);
  if (memberCount >= MAX_GROUP_MEMBERS) throw new AppError("GROUP_FULL");
  if (myGroups >= MAX_GROUPS_PER_USER) throw new AppError("GROUP_LIMIT_REACHED");

  await db.$transaction(async (tx) => {
    await tx.groupInvite.delete({ where: { id: inviteId } });
    await tx.groupMember.upsert({
      where: { groupId_userId: { groupId: invite.groupId, userId: actor.id } },
      create: { groupId: invite.groupId, userId: actor.id, role: "MEMBER" },
      update: {},
    });
  });
  publish([actor.id], { type: "groups.changed" });
  publish([actor.id], { type: "invites.changed" });
  await publishToGroup(invite.groupId, { type: "group.members.changed", groupId: invite.groupId });
  return { groupId: invite.groupId };
}

/** The invitee declines, or the inviter / group owner withdraws the invitation. */
export async function deleteInvite(actor: Actor, inviteId: string) {
  const invite = await db.groupInvite.findUnique({
    where: { id: inviteId },
    select: { groupId: true, inviteeId: true, inviterId: true },
  });
  if (!invite) throw new AppError("NOT_FOUND");
  const allowed =
    invite.inviteeId === actor.id ||
    invite.inviterId === actor.id ||
    (await membershipRole(invite.groupId, actor.id)) === "OWNER";
  if (!allowed) throw new AppError("NOT_FOUND");
  await db.groupInvite.delete({ where: { id: inviteId } });
  publish([invite.inviteeId], { type: "invites.changed" });
  await publishToGroup(invite.groupId, { type: "group.members.changed", groupId: invite.groupId });
}
