import "server-only";
import { avatarFor } from "@/lib/avatar";
import { CHAT_HISTORY_PAGE_SIZE, DATA_TOPIC } from "@/lib/constants";
import { db } from "@/lib/db/client";
import { AppError } from "@/lib/errors";
import { getMediaGateway } from "@/lib/livekit/gateway";
import { enforceRateLimit, LIMITS } from "@/lib/rate-limit";
import { chatMessageSchema } from "@/lib/validation/room";
import type { ChatEventDto, ChatMessageDto } from "@/types/api";
import { canAccessRoom, canPostMessage, type Decision, type MembershipView } from "./permissions";

type Actor = { id: string; name: string; avatar: string | null };

const DUPLICATE_WINDOW_MS = 30_000;

const messageSelect = {
  id: true,
  content: true,
  createdAt: true,
  sender: { select: { id: true, name: true, avatar: true } },
} as const;

function toMessageDto(row: {
  id: string;
  content: string;
  createdAt: Date;
  sender: { id: string; name: string; avatar: string | null };
}): ChatMessageDto {
  return {
    id: row.id,
    content: row.content,
    createdAt: row.createdAt.toISOString(),
    sender: { id: row.sender.id, name: row.sender.name, avatar: avatarFor(row.sender.id, row.sender.avatar) },
  };
}

async function loadRoomAccess(roomId: string, userId: string) {
  const room = await db.room.findUnique({
    where: { id: roomId },
    select: {
      id: true,
      hostId: true,
      status: true,
      expiresAt: true,
      isPrivate: true,
      maxParticipants: true,
      allowChat: true,
      allowViewerMic: true,
      participants: { where: { userId }, select: { role: true, canSpeak: true, removedAt: true } },
    },
  });
  if (!room) throw new AppError("NOT_FOUND");
  return { room, membership: (room.participants[0] ?? null) as MembershipView };
}

function assertDecision(decision: Decision) {
  if (!decision.ok) throw new AppError(decision.code);
}

/** Chat history, newest page first; returned in chronological order. Members only. */
export async function listMessages(
  actor: Actor,
  roomId: string,
  before?: string,
): Promise<{ messages: ChatMessageDto[]; hasMore: boolean }> {
  const { room, membership } = await loadRoomAccess(roomId, actor.id);
  assertDecision(canAccessRoom(room, membership, actor.id, new Date()));

  const rows = await db.roomMessage.findMany({
    where: { roomId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: CHAT_HISTORY_PAGE_SIZE + 1,
    ...(before ? { cursor: { id: before }, skip: 1 } : {}),
    select: messageSelect,
  });
  const hasMore = rows.length > CHAT_HISTORY_PAGE_SIZE;
  return { messages: rows.slice(0, CHAT_HISTORY_PAGE_SIZE).reverse().map(toMessageDto), hasMore };
}

/**
 * Validate, authorize, rate-limit, persist and broadcast a chat message.
 * The broadcast is sent by the server over the LiveKit data channel, so clients
 * can trust the sender identity (participants cannot publish data themselves).
 */
export async function postMessage(actor: Actor, roomId: string, rawContent: unknown): Promise<ChatMessageDto> {
  const { content } = chatMessageSchema.parse({ content: rawContent });
  const { room, membership } = await loadRoomAccess(roomId, actor.id);
  assertDecision(canPostMessage(room, membership, actor.id, new Date()));

  await enforceRateLimit(`chat:${roomId}:${actor.id}`, LIMITS.chatPerUserRoom.limit, LIMITS.chatPerUserRoom.windowMs);

  const previous = await db.roomMessage.findFirst({
    where: { roomId, senderId: actor.id, createdAt: { gt: new Date(Date.now() - DUPLICATE_WINDOW_MS) } },
    orderBy: { createdAt: "desc" },
    select: { content: true },
  });
  if (previous?.content === content) throw new AppError("DUPLICATE_MESSAGE");

  const row = await db.roomMessage.create({
    data: { roomId, senderId: actor.id, content },
    select: messageSelect,
  });
  const message = toMessageDto(row);

  const event: ChatEventDto = { type: "chat.message", message };
  try {
    await getMediaGateway().broadcast(roomId, DATA_TOPIC.chat, event);
  } catch (error) {
    // Message is persisted; connected clients will see it on their next history load.
    console.warn("[chat] broadcast failed", error);
  }
  return message;
}
