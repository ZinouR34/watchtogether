"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Loader2, SendHorizontal } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useRoomUi } from "@/components/room/room-ui-context";
import { UserAvatar } from "@/components/user-avatar";
import { ApiError } from "@/lib/api/client";
import { CHAT_MESSAGE_MAX_LENGTH } from "@/lib/constants";
import { formatClock } from "@/lib/format";
import { format, useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import type { ChatMessageDto } from "@/types/api";

const GROUP_WINDOW_MS = 3 * 60_000;

function isGrouped(prev: ChatMessageDto | undefined, msg: ChatMessageDto) {
  return (
    !!prev &&
    prev.sender.id === msg.sender.id &&
    new Date(msg.createdAt).getTime() - new Date(prev.createdAt).getTime() < GROUP_WINDOW_MS
  );
}

export function ChatPanel() {
  const t = useT();
  const { chat, me, isHost, settings, hostIdentity } = useRoomUi();
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const canChat = isHost || settings.allowChat;
  const tooLong = draft.length > CHAT_MESSAGE_MAX_LENGTH;

  // Auto-scroll to the newest message unless the user scrolled up to read history.
  useLayoutEffect(() => {
    const el = listRef.current;
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [chat.messages.length]);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, []);

  function onScroll() {
    const el = listRef.current;
    if (!el) return;
    stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }

  async function send() {
    const content = draft.trim();
    if (!content || sending || tooLong) return;
    setSending(true);
    stickToBottom.current = true;
    try {
      await chat.send(content);
      setDraft("");
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : t.errors.INTERNAL);
    } finally {
      setSending(false);
    }
  }

  async function loadOlder() {
    const el = listRef.current;
    const before = el?.scrollHeight ?? 0;
    setLoadingOlder(true);
    stickToBottom.current = false;
    try {
      await chat.loadOlder();
      requestAnimationFrame(() => {
        if (el) el.scrollTop = el.scrollHeight - before;
      });
    } catch {
      toast.error(t.errors.INTERNAL);
    } finally {
      setLoadingOlder(false);
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div
        ref={listRef}
        onScroll={onScroll}
        className="min-h-0 flex-1 overflow-y-auto px-3 py-3"
        aria-live="polite"
        aria-relevant="additions"
        data-testid="chat-messages"
      >
        {chat.hasMore && (
          <div className="mb-3 flex justify-center">
            <Button variant="ghost" size="sm" onClick={loadOlder} disabled={loadingOlder}>
              {loadingOlder && <Loader2 className="animate-spin" data-icon="inline-start" />}
              {t.chat.loadOlder}
            </Button>
          </div>
        )}
        {chat.loading ? (
          <div className="flex h-full items-center justify-center">
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
          </div>
        ) : chat.messages.length === 0 ? (
          <div className="flex h-full items-center justify-center px-6 text-center text-sm text-muted-foreground">
            {t.chat.empty}
          </div>
        ) : (
          <ol className="flex flex-col">
            {chat.messages.map((msg, i) => {
              const grouped = isGrouped(chat.messages[i - 1], msg);
              const mine = msg.sender.id === me.id;
              return (
                <li key={msg.id} className={cn("flex gap-2.5 rounded-lg px-1.5 py-0.5 hover:bg-white/[0.025]", !grouped && "mt-3 first:mt-0")} data-testid="chat-message">
                  <div className="w-8 shrink-0">
                    {!grouped && <UserAvatar userId={msg.sender.id} name={msg.sender.name} avatar={msg.sender.avatar} size="sm" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    {!grouped && (
                      <div className="flex items-baseline gap-2">
                        <span className={cn("truncate text-[13px] font-semibold", mine && "text-[#b9b0ff]")}>
                          {mine ? t.common.you : msg.sender.name}
                        </span>
                        {msg.sender.id === hostIdentity && (
                          <span className="rounded bg-violet/20 px-1 text-[10px] font-medium uppercase tracking-wide text-[#b9b0ff]">
                            {t.common.host}
                          </span>
                        )}
                        <time className="text-[11px] text-muted-foreground" dateTime={msg.createdAt}>
                          {formatClock(msg.createdAt)}
                        </time>
                      </div>
                    )}
                    <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground/90">{msg.content}</p>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>

      <div className="shrink-0 border-t border-white/[0.06] p-3">
        {canChat ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
            className="flex flex-col gap-1.5"
          >
            <div className="flex items-end gap-2 rounded-xl border border-white/[0.08] bg-graphite px-2 py-1.5 focus-within:border-violet/50">
              <label htmlFor="chat-input" className="sr-only">
                {t.chat.placeholder}
              </label>
              <textarea
                id="chat-input"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void send();
                  }
                }}
                rows={1}
                placeholder={t.chat.placeholder}
                aria-invalid={tooLong}
                className="max-h-28 min-h-8 flex-1 resize-none bg-transparent px-1 py-1.5 text-sm outline-none placeholder:text-muted-foreground"
                data-testid="chat-input"
              />
              <Button
                type="submit"
                variant="brand"
                size="icon"
                aria-label={t.chat.send}
                disabled={!draft.trim() || sending || tooLong}
                data-testid="chat-send"
              >
                {sending ? <Loader2 className="animate-spin" /> : <SendHorizontal />}
              </Button>
            </div>
            {draft.length > CHAT_MESSAGE_MAX_LENGTH * 0.8 && (
              <p className={cn("text-end font-mono text-[11px] tabular", tooLong ? "text-tally" : "text-muted-foreground")}>
                {tooLong ? format(t.chat.tooLong, { max: CHAT_MESSAGE_MAX_LENGTH }) : `${draft.length}/${CHAT_MESSAGE_MAX_LENGTH}`}
              </p>
            )}
          </form>
        ) : (
          <p className="rounded-lg bg-white/[0.03] px-3 py-2.5 text-center text-[13px] text-muted-foreground">{t.chat.disabled}</p>
        )}
      </div>
    </div>
  );
}
