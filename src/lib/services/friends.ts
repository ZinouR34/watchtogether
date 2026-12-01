import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { MAX_FRIENDS } from "@/lib/constants";
import { db } from "@/lib/db/client";
import { AppError } from "@/lib/errors";
import { enforceRateLimit, LIMITS } from "@/lib/rate-limit";
import { hub } from "@/lib/realtime/hub";
import type { FriendDto, FriendRequestDto, FriendsStateDto } from "@/types/api";
import { publish } from "./audience";
import { friendRequestAction, pairKey } from "./permissions";
import { toUserDto, userSelect } from "./users";

type Actor = { id: string };

const friendshipSelect = {
  id: true,
  status: true,
  requesterId: true,
  addresseeId: true,
  createdAt: true,
  acceptedAt: true,
  requester: { select: userSelect },
  addressee: { select: userSelect },
} as const;

/** Friends (accepted) and pending requests in both directions. */
export async function listFriends(userId: string): Promise<FriendsStateDto> {
  const rows = await db.friendship.findMany({
    where: { OR: [{ requesterId: userId }, { addresseeId: userId }] },
    select: friendshipSelect,
    orderBy: { createdAt: "desc" },
  });
  const friends: FriendDto[] = [];
  const requests: FriendRequestDto[] = [];
  for (const row of rows) {
    const other = row.requesterId === userId ? row.addressee : row.requester;
    if (row.status === "ACCEPTED") {
      friends.push({ friendshipId: row.id, user: toUserDto(other), since: (row.acceptedAt ?? row.createdAt).toISOString() });
    } else {
      requests.push({
        id: row.id,
        user: toUserDto(other),
        direction: row.addresseeId === userId ? "incoming" : "outgoing",
        createdAt: row.createdAt.toISOString(),
      });
    }
  }
  friends.sort((a, b) => a.user.name.localeCompare(b.user.name));
  return { friends, requests, online: friends.map((f) => f.user.id).filter((id) => hub.isOnline(id)) };
}

export async function areFriends(a: string, b: string): Promise<boolean> {
  const row = await db.friendship.findUnique({ where: { pairKey: pairKey(a, b) }, select: { status: true } });
  return row?.status === "ACCEPTED";
}

async function assertBelowFriendLimit(userId: string) {
  const count = await db.friendship.count({
    where: { status: "ACCEPTED", OR: [{ requesterId: userId }, { addresseeId: userId }] },
  });
  if (count >= MAX_FRIENDS) throw new AppError("FRIEND_LIMIT_REACHED");
}

/**
 * "Add friend" by username. If that person already sent us a request, this
 * accepts it instead of creating a second one.
 */
export async function sendFriendRequest(actor: Actor, username: string): Promise<{ status: "sent" | "accepted" }> {
  await enforceRateLimit(`friends:${actor.id}`, LIMITS.friendRequestPerUser.limit, LIMITS.friendRequestPerUser.windowMs);
  const target = await db.user.findUnique({ where: { username }, select: { id: true } });
  if (!target) throw new AppError("USER_NOT_FOUND");

  const key = pairKey(actor.id, target.id);
  const existing = await db.friendship.findUnique({
    where: { pairKey: key },
    select: { id: true, requesterId: true, status: true },
  });
  const decision = friendRequestAction(actor.id, target.id, existing);
  if (!decision.ok) throw new AppError(decision.code);

  await assertBelowFriendLimit(actor.id);
  if (decision.action === "accept") {
    await db.friendship.update({ where: { id: existing!.id }, data: { status: "ACCEPTED", acceptedAt: new Date() } });
  } else {
    try {
      await db.friendship.create({ data: { pairKey: key, requesterId: actor.id, addresseeId: target.id } });
    } catch (error) {
      // The other person added us at the same moment.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new AppError("REQUEST_ALREADY_SENT");
      }
      throw error;
    }
  }
  publish([actor.id, target.id], { type: "friends.changed" });
  return { status: decision.action === "accept" ? "accepted" : "sent" };
}

export async function acceptFriendRequest(actor: Actor, friendshipId: string) {
  const row = await db.friendship.findUnique({
    where: { id: friendshipId },
    select: { addresseeId: true, requesterId: true, status: true },
  });
  if (!row || row.addresseeId !== actor.id) throw new AppError("NOT_FOUND");
  if (row.status === "ACCEPTED") return;
  await assertBelowFriendLimit(actor.id);
  await db.friendship.update({ where: { id: friendshipId }, data: { status: "ACCEPTED", acceptedAt: new Date() } });
  publish([row.requesterId, row.addresseeId], { type: "friends.changed" });
}

/** Decline an incoming request, cancel an outgoing one, or unfriend. */
export async function removeFriendship(actor: Actor, friendshipId: string) {
  const row = await db.friendship.findUnique({
    where: { id: friendshipId },
    select: { requesterId: true, addresseeId: true },
  });
  if (!row || (row.requesterId !== actor.id && row.addresseeId !== actor.id)) throw new AppError("NOT_FOUND");
  await db.friendship.delete({ where: { id: friendshipId } });
  publish([row.requesterId, row.addresseeId], { type: "friends.changed" });
}
