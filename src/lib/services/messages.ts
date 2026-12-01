import "server-only";
import { MESSAGE_PAGE_SIZE } from "@/lib/constants";
import { db } from "@/lib/db/client";
import { AppError } from "@/lib/errors";
import { enforceRateLimit, LIMITS } from "@/lib/rate-limit";
import { messageSchema } from "@/lib/validation/social";
import type { MessageDto, MessagePageDto } from "@/types/api";
import { publishToGroup } from "./audience";
import { requireChannelAccess } from "./groups";
import { toUserDto, userSelect } from "./users";

type Actor = { id: string };

const DUPLICATE_WINDOW_MS = 30_000;

const messageSelect = {
  id: true,
  channelId: true,
  content: true,
  createdAt: true,
  sender: { select: userSelect },
} as const;

function toMessageDto(row: {
  id: string;
  channelId: string;
  content: string;
  createdAt: Date;
  sender: { id: string; name: string; username: string; avatar: string | null };
}): MessageDto {
  return {
    id: row.id,
    channelId: row.channelId,
    content: row.content,
    createdAt: row.createdAt.toISOString(),
    sender: toUserDto(row.sender),
  };
}

async function requireTextChannel(channelId: string, userId: string) {
  const channel = await requireChannelAccess(channelId, userId);
  if (channel.type !== "TEXT") throw new AppError("WRONG_CHANNEL_TYPE");
  return channel;
}

/** Message history, newest page first; returned in chronological order. Members only. */
export async function listChannelMessages(actor: Actor, channelId: string, before?: string): Promise<MessagePageDto> {
  await requireTextChannel(channelId, actor.id);
  const rows = await db.channelMessage.findMany({
    where: { channelId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: MESSAGE_PAGE_SIZE + 1,
    ...(before ? { cursor: { id: before }, skip: 1 } : {}),
    select: messageSelect,
  });
  const hasMore = rows.length > MESSAGE_PAGE_SIZE;
  return { messages: rows.slice(0, MESSAGE_PAGE_SIZE).reverse().map(toMessageDto), hasMore };
}

/** Validate, authorize, rate-limit, persist and deliver live to every group member. */
export async function postChannelMessage(actor: Actor, channelId: string, rawContent: unknown): Promise<MessageDto> {
  const { content } = messageSchema.parse({ content: rawContent });
  const channel = await requireTextChannel(channelId, actor.id);
  await enforceRateLimit(
    `message:${channelId}:${actor.id}`,
    LIMITS.messagePerUserChannel.limit,
    LIMITS.messagePerUserChannel.windowMs,
  );

  const previous = await db.channelMessage.findFirst({
    where: { channelId, senderId: actor.id, createdAt: { gt: new Date(Date.now() - DUPLICATE_WINDOW_MS) } },
    orderBy: { createdAt: "desc" },
    select: { content: true },
  });
  if (previous?.content === content) throw new AppError("DUPLICATE_MESSAGE");

  const row = await db.channelMessage.create({ data: { channelId, senderId: actor.id, content }, select: messageSelect });
  const message = toMessageDto(row);
  await publishToGroup(channel.groupId, { type: "message.created", message });
  return message;
}
