import "server-only";
import { db } from "@/lib/db/client";
import { hub } from "@/lib/realtime/hub";
import type { AppEventDto } from "@/types/api";

/**
 * Who receives which realtime event. Every event goes only to people allowed
 * to see it: group events to that group's members, friend events to the two
 * people involved, presence to friends and group co-members.
 */

export async function friendIds(userId: string): Promise<string[]> {
  const rows = await db.friendship.findMany({
    where: { status: "ACCEPTED", OR: [{ requesterId: userId }, { addresseeId: userId }] },
    select: { requesterId: true, addresseeId: true },
  });
  return rows.map((r) => (r.requesterId === userId ? r.addresseeId : r.requesterId));
}

export async function groupMemberIds(groupId: string): Promise<string[]> {
  const rows = await db.groupMember.findMany({ where: { groupId }, select: { userId: true } });
  return rows.map((r) => r.userId);
}

/** Friends + everyone who shares a group with the user (excluding the user). */
export async function presenceAudience(userId: string): Promise<string[]> {
  const [friends, coMembers] = await Promise.all([
    friendIds(userId),
    db.groupMember.findMany({
      where: { group: { members: { some: { userId } } }, userId: { not: userId } },
      select: { userId: true },
      distinct: ["userId"],
    }),
  ]);
  return [...new Set([...friends, ...coMembers.map((m) => m.userId)])];
}

export function publish(userIds: Iterable<string>, event: AppEventDto) {
  hub.publish(userIds, event);
}

export async function publishToGroup(groupId: string, event: AppEventDto, extra: string[] = []) {
  hub.publish([...(await groupMemberIds(groupId)), ...extra], event);
}
