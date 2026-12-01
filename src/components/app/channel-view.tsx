"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Crown, Hash, Loader2, SendHorizontal, Users, Volume2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { UserAvatar } from "@/components/user-avatar";
import { VoiceChannelView } from "@/components/voice/voice-view";
import { useLocalStorageState } from "@/hooks/use-local-storage-state";
import { ApiError } from "@/lib/api/client";
import { MESSAGE_MAX_LENGTH } from "@/lib/constants";
import { formatClock } from "@/lib/format";
import { format, useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import type { ChannelDto, GroupSummaryDto, MessageDto } from "@/types/api";
import { useAppActions, useAppState } from "./app-state";
import { AvatarWithStatus } from "./sidebar";

/** /app/<group>: open the group's first text channel. */
export function GroupLanding({ groupId }: { groupId: string }) {
  const router = useRouter();
  const { groups } = useAppState();
  const group = groups.find((g) => g.id === groupId);
  const first = group?.channels.find((c) => c.type === "TEXT") ?? group?.channels[0];
  useEffect(() => {
    router.replace(group && first ? `/app/${group.id}/${first.id}` : "/app");
  }, [first, group, router]);
  return <div className="flex-1" />;
}

export function ChannelView({ groupId, channelId }: { groupId: string; channelId: string }) {
  const router = useRouter();
  const { groups } = useAppState();
  const group = groups.find((g) => g.id === groupId);
  const channel = group?.channels.find((c) => c.id === channelId);

  useEffect(() => {
    if (!group) router.replace("/app");
    else if (!channel) router.replace(`/app/${group.id}`);
  }, [channel, group, router]);

  if (!group || !channel) return <div className="flex-1" />;
  return channel.type === "TEXT" ? (
    <TextChannel key={channel.id} group={group} channel={channel} />
  ) : (
    <VoiceChannelView key={channel.id} group={group} channel={channel} />
  );
}

// --- Text channel ----------------------------------------------------------------

const GROUP_WINDOW_MS = 5 * 60_000;
const isBool = (v: unknown): v is boolean => typeof v === "boolean";

function sameDay(a: string, b: string) {
  return new Date(a).toDateString() === new Date(b).toDateString();
}

function dayLabel(iso: string, t: ReturnType<typeof useT>) {
  const date = new Date(iso);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86_400_000);
  if (date.toDateString() === today.toDateString()) return t.chat.today;
  if (date.toDateString() === yesterday.toDateString()) return t.chat.yesterday;
  return new Intl.DateTimeFormat("en", { dateStyle: "long" }).format(date);
}

function isGrouped(prev: MessageDto | undefined, msg: MessageDto) {
  return (
    !!prev &&
    prev.sender.id === msg.sender.id &&
    sameDay(prev.createdAt, msg.createdAt) &&
    new Date(msg.createdAt).getTime() - new Date(prev.createdAt).getTime() < GROUP_WINDOW_MS
  );
}

function TextChannel({ group, channel }: { group: GroupSummaryDto; channel: ChannelDto }) {
  const t = useT();
  const { messages } = useAppState();
  const { loadMessages, setActiveChannel } = useAppActions();
  const [showMembers, setShowMembers] = useLocalStorageState("wt.showMembers", true, isBool);
  const state = messages[channel.id];

  useEffect(() => {
    setActiveChannel(channel.id);
    return () => setActiveChannel(null);
  }, [channel.id, setActiveChannel]);

  useEffect(() => {
    if (!state?.loaded) void loadMessages(channel.id).catch(() => undefined);
  }, [channel.id, loadMessages, state?.loaded]);

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="text-channel">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-black/40 px-4 ps-12 shadow-[0_1px_0_rgb(255_255_255/0.03)] md:ps-4">
        <Hash className="size-5 shrink-0 text-muted-foreground" />
        <h1 className="truncate font-display text-[15px] font-bold">{channel.name}</h1>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => setShowMembers(!showMembers)}
              aria-pressed={showMembers}
              aria-label={t.groups.membersPanel}
              className={cn(
                "ms-auto rounded-md p-1.5 hover:bg-white/[0.06]",
                showMembers ? "text-foreground" : "text-muted-foreground",
              )}
            >
              <Users className="size-5" />
            </button>
          </TooltipTrigger>
          <TooltipContent>{t.groups.membersPanel}</TooltipContent>
        </Tooltip>
      </header>
      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          <MessageList channel={channel} state={state} />
          <Composer channel={channel} />
        </div>
        {showMembers && <MemberList group={group} />}
      </div>
    </div>
  );
}

function MessageList({
  channel,
  state,
}: {
  channel: ChannelDto;
  state: { items: MessageDto[]; hasMore: boolean; loaded: boolean } | undefined;
}) {
  const t = useT();
  const { me } = useAppState();
  const { loadMessages } = useAppActions();
  const listRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const items = state?.items ?? [];

  useLayoutEffect(() => {
    const el = listRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [items.length]);

  async function older() {
    const el = listRef.current;
    const before = el?.scrollHeight ?? 0;
    stick.current = false;
    setLoadingOlder(true);
    try {
      await loadMessages(channel.id, true);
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
    <div
      ref={listRef}
      onScroll={() => {
        const el = listRef.current;
        if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
      }}
      className="min-h-0 flex-1 overflow-y-auto py-4"
      aria-live="polite"
      aria-relevant="additions"
      data-testid="chat-messages"
    >
      {!state?.loaded ? (
        <div className="flex h-full items-center justify-center">
          <Loader2 className="size-5 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <>
          {state.hasMore ? (
            <div className="mb-3 flex justify-center">
              <Button variant="ghost" size="sm" onClick={() => void older()} disabled={loadingOlder}>
                {loadingOlder && <Loader2 className="animate-spin" data-icon="inline-start" />}
                {t.chat.loadOlder}
              </Button>
            </div>
          ) : (
            <div className="mb-4 px-4">
              <span className="mb-3 flex size-16 items-center justify-center rounded-full bg-white/[0.06]">
                <Hash className="size-9" />
              </span>
              <p className="font-display text-2xl font-bold">{format(t.channels.welcomeTitle, { name: channel.name })}</p>
              <p className="mt-1 text-sm text-muted-foreground">{format(t.channels.welcomeBody, { name: channel.name })}</p>
            </div>
          )}
          <ol className="flex flex-col">
            {items.map((msg, i) => {
              const prev = items[i - 1];
              const newDay = !prev || !sameDay(prev.createdAt, msg.createdAt);
              const grouped = !newDay && isGrouped(prev, msg);
              return (
                <li key={msg.id} data-testid="chat-message">
                  {newDay && (
                    <div className="my-3 flex items-center gap-3 px-4" role="separator">
                      <span className="h-px flex-1 bg-white/[0.07]" />
                      <span className="text-[11px] font-semibold text-muted-foreground">{dayLabel(msg.createdAt, t)}</span>
                      <span className="h-px flex-1 bg-white/[0.07]" />
                    </div>
                  )}
                  <div className={cn("group/msg flex gap-4 px-4 py-0.5 hover:bg-white/[0.02]", !grouped && "mt-3")}>
                    <div className="w-10 shrink-0">
                      {grouped ? (
                        <time className="mt-1 hidden text-[10px] text-muted-foreground group-hover/msg:block" dateTime={msg.createdAt}>
                          {formatClock(msg.createdAt)}
                        </time>
                      ) : (
                        <UserAvatar userId={msg.sender.id} name={msg.sender.name} avatar={msg.sender.avatar} size="md" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      {!grouped && (
                        <div className="flex items-baseline gap-2">
                          <span className={cn("truncate text-[15px] font-semibold", msg.sender.id === me.id && "text-[#b9b0ff]")}>
                            {msg.sender.name}
                          </span>
                          <time className="text-[11px] text-muted-foreground" dateTime={msg.createdAt}>
                            {formatClock(msg.createdAt)}
                          </time>
                        </div>
                      )}
                      <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-foreground/90">{msg.content}</p>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        </>
      )}
    </div>
  );
}

function Composer({ channel }: { channel: ChannelDto }) {
  const t = useT();
  const { sendMessage } = useAppActions();
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const tooLong = draft.length > MESSAGE_MAX_LENGTH;

  async function send() {
    const content = draft.trim();
    if (!content || sending || tooLong) return;
    setSending(true);
    try {
      await sendMessage(channel.id, content);
      setDraft("");
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : t.errors.INTERNAL);
    } finally {
      setSending(false);
    }
  }

  return (
    <form
      className="shrink-0 px-4 pb-5"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <div className="flex items-end gap-2 rounded-xl bg-graphite px-3 py-1.5 ring-1 ring-white/[0.05] focus-within:ring-violet/50">
        <label htmlFor="composer" className="sr-only">
          {format(t.channels.placeholder, { name: channel.name })}
        </label>
        <textarea
          id="composer"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send();
            }
          }}
          rows={1}
          placeholder={format(t.channels.placeholder, { name: channel.name })}
          aria-invalid={tooLong}
          className="max-h-40 min-h-9 flex-1 resize-none bg-transparent py-2 text-[15px] outline-none placeholder:text-muted-foreground [field-sizing:content]"
          data-testid="chat-input"
        />
        <Button
          type="submit"
          variant="ghost"
          size="icon"
          aria-label={t.chat.send}
          disabled={!draft.trim() || sending || tooLong}
          className="mb-0.5 text-muted-foreground hover:text-foreground"
          data-testid="chat-send"
        >
          {sending ? <Loader2 className="animate-spin" /> : <SendHorizontal />}
        </Button>
      </div>
      {draft.length > MESSAGE_MAX_LENGTH * 0.9 && (
        <p className={cn("mt-1 text-end font-mono text-[11px] tabular", tooLong ? "text-tally" : "text-muted-foreground")}>
          {tooLong ? format(t.chat.tooLong, { max: MESSAGE_MAX_LENGTH }) : `${draft.length}/${MESSAGE_MAX_LENGTH}`}
        </p>
      )}
    </form>
  );
}

function MemberList({ group }: { group: GroupSummaryDto }) {
  const t = useT();
  const { details, online, voice } = useAppState();
  const members = details[group.id]?.members ?? [];
  const inVoice = new Set(
    Object.values(voice)
      .filter((v) => v.groupId === group.id)
      .flatMap((v) => v.members.map((m) => m.user.id)),
  );
  const onlineMembers = members.filter((m) => online.has(m.user.id));
  const offlineMembers = members.filter((m) => !online.has(m.user.id));

  const list = (title: string, items: typeof members, dim: boolean) =>
    items.length > 0 && (
      <section className="mb-4">
        <h3 className="mb-1 px-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>
        <ul>
          {items.map((m) => (
            <li key={m.user.id} className={cn("flex items-center gap-2.5 rounded-md px-2 py-1.5 hover:bg-white/[0.04]", dim && "opacity-45")}>
              <AvatarWithStatus user={m.user} online={!dim} />
              <span className="min-w-0 flex-1 truncate text-sm">{m.user.name}</span>
              {inVoice.has(m.user.id) && <Volume2 className="size-3.5 text-signal" />}
              {m.role === "OWNER" && <Crown className="size-3.5 text-amber-300" aria-label={t.groups.owner} />}
            </li>
          ))}
        </ul>
      </section>
    );

  return (
    <aside className="hidden w-60 shrink-0 overflow-y-auto bg-charcoal/60 px-2 py-4 lg:block" aria-label={t.groups.membersPanel} data-testid="member-list">
      {list(format(t.groups.online, { count: onlineMembers.length }), onlineMembers, false)}
      {list(format(t.groups.offline, { count: offlineMembers.length }), offlineMembers, true)}
    </aside>
  );
}
