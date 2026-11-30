"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/api/client";
import type { ChatMessageDto } from "@/types/api";

type Page = { messages: ChatMessageDto[]; hasMore: boolean };

function mergeMessages(existing: ChatMessageDto[], incoming: ChatMessageDto[]): ChatMessageDto[] {
  const byId = new Map(existing.map((m) => [m.id, m]));
  for (const m of incoming) byId.set(m.id, m);
  return Array.from(byId.values()).sort((a, b) =>
    a.createdAt === b.createdAt ? a.id.localeCompare(b.id) : a.createdAt.localeCompare(b.createdAt),
  );
}

/**
 * Room chat state: history (paged), live messages from server broadcasts, sending,
 * and an unread counter while the chat panel is hidden.
 */
export function useChat(roomId: string, myId: string, visible: boolean) {
  const [messages, setMessages] = useState<ChatMessageDto[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [unread, setUnread] = useState(0);
  const visibleRef = useRef(visible);

  useEffect(() => {
    visibleRef.current = visible;
  }, [visible]);

  useEffect(() => {
    let cancelled = false;
    apiFetch<Page>(`/api/rooms/${roomId}/messages`)
      .then((res) => {
        if (cancelled) return;
        setMessages((prev) => mergeMessages(prev, res.messages));
        setHasMore(res.hasMore);
      })
      .catch(() => undefined) // history is best-effort; live messages still arrive
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [roomId]);

  const loadOlder = useCallback(async () => {
    const oldest = messages[0];
    if (!oldest) return;
    const res = await apiFetch<Page>(`/api/rooms/${roomId}/messages?before=${encodeURIComponent(oldest.id)}`);
    setMessages((prev) => mergeMessages(prev, res.messages));
    setHasMore(res.hasMore);
  }, [messages, roomId]);

  const receive = useCallback(
    (message: ChatMessageDto) => {
      setMessages((prev) => mergeMessages(prev, [message]));
      if (!visibleRef.current && message.sender.id !== myId) setUnread((n) => n + 1);
    },
    [myId],
  );

  const send = useCallback(
    async (content: string) => {
      const { message } = await apiFetch<{ message: ChatMessageDto }>(`/api/rooms/${roomId}/messages`, {
        method: "POST",
        body: { content },
      });
      setMessages((prev) => mergeMessages(prev, [message]));
    },
    [roomId],
  );

  const markRead = useCallback(() => setUnread(0), []);

  return { messages, hasMore, loading, unread: visible ? 0 : unread, send, loadOlder, receive, markRead };
}

export type ChatState = ReturnType<typeof useChat>;
