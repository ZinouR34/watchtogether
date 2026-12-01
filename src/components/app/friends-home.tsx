"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, Loader2, UserPlus, Users, Volume2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ApiError, apiFetch } from "@/lib/api/client";
import { format, useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import type { FriendDto, FriendRequestDto, GroupInviteDto } from "@/types/api";
import { useAppActions, useAppState } from "./app-state";
import { ConfirmDialog } from "./dialogs";
import { GroupIcon } from "./group-icon";
import { AvatarWithStatus } from "./sidebar";

type Tab = "online" | "all" | "pending" | "invites" | "add";

function RowAction({
  label,
  tone = "default",
  onClick,
  disabled,
  children,
  testId,
}: {
  label: string;
  tone?: "default" | "accept" | "danger";
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
  testId?: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={onClick}
          disabled={disabled}
          aria-label={label}
          data-testid={testId}
          className={cn(
            "flex size-9 items-center justify-center rounded-full bg-white/[0.05] text-muted-foreground transition-colors disabled:opacity-50 [&_svg]:size-[18px]",
            tone === "accept" && "hover:text-signal",
            tone === "danger" && "hover:text-tally",
            tone === "default" && "hover:text-foreground",
          )}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function errorText(error: unknown, fallback: string) {
  return error instanceof ApiError ? (Object.values(error.fields)[0] ?? error.message) : fallback;
}

export function FriendsHome() {
  const t = useT();
  const { friends, requests, invites, online } = useAppState();
  const { setActiveChannel: setActive } = useAppActions();
  const incoming = requests.filter((r) => r.direction === "incoming").length;
  const [tab, setTab] = useState<Tab>(() => (friends.length === 0 ? (invites.length > 0 || incoming > 0 ? "pending" : "add") : "online"));

  useEffect(() => setActive(null), [setActive]);

  const tabs: { id: Tab; label: string; badge?: number }[] = [
    { id: "online", label: t.friends.tabOnline },
    { id: "all", label: t.friends.tabAll },
    { id: "pending", label: t.friends.tabPending, badge: incoming },
    { id: "invites", label: t.friends.tabInvites, badge: invites.length },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="friends-home">
      <header className="flex h-12 shrink-0 items-center gap-2 overflow-x-auto border-b border-black/40 px-4 ps-12 shadow-[0_1px_0_rgb(255_255_255/0.03)] md:ps-4">
        <Users className="size-5 shrink-0 text-muted-foreground" />
        <h1 className="me-2 font-display text-[15px] font-bold">{t.friends.title}</h1>
        <span className="me-1 h-6 w-px shrink-0 bg-white/10" aria-hidden="true" />
        <nav className="flex items-center gap-1" role="tablist">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => setTab(item.id)}
              data-testid={`friends-tab-${item.id}`}
              className={cn(
                "flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1 text-[15px] font-medium transition-colors",
                tab === item.id ? "bg-white/[0.1] text-foreground" : "text-muted-foreground hover:bg-white/[0.05] hover:text-foreground",
              )}
            >
              {item.label}
              {!!item.badge && (
                <span className="flex min-w-5 items-center justify-center rounded-full bg-tally px-1.5 text-[11px] font-bold text-white tabular">
                  {item.badge}
                </span>
              )}
            </button>
          ))}
          <button
            type="button"
            role="tab"
            aria-selected={tab === "add"}
            onClick={() => setTab("add")}
            data-testid="friends-tab-add"
            className={cn(
              "ms-1 shrink-0 rounded-md px-2.5 py-1 text-[15px] font-medium transition-colors",
              tab === "add" ? "bg-transparent text-signal" : "bg-signal/90 text-ink hover:bg-signal",
            )}
          >
            {t.friends.addFriend}
          </button>
        </nav>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
        {tab === "add" && <AddFriend />}
        {tab === "online" && <FriendList friends={friends.filter((f) => online.has(f.user.id))} kind="online" onAdd={() => setTab("add")} />}
        {tab === "all" && <FriendList friends={friends} kind="all" onAdd={() => setTab("add")} />}
        {tab === "pending" && <PendingList requests={requests} />}
        {tab === "invites" && <InviteList invites={invites} />}
      </div>
    </div>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{children}</h2>;
}

function Empty({ title, body, action }: { title?: string; body: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-16 text-center">
      <span className="mb-5 flex size-16 items-center justify-center rounded-2xl border border-violet/30 bg-violet/10 text-[#a99fff]">
        <Users className="size-8" />
      </span>
      {title && <p className="font-display text-lg font-bold">{title}</p>}
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">{body}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

function Row({ children, testId }: { children: React.ReactNode; testId?: string }) {
  return (
    <li
      className="group/row flex items-center gap-3 border-t border-white/[0.05] px-2 py-2.5 first:border-t-0 hover:rounded-lg hover:bg-white/[0.03]"
      data-testid={testId}
    >
      {children}
    </li>
  );
}

function FriendList({ friends, kind, onAdd }: { friends: FriendDto[]; kind: "online" | "all"; onAdd: () => void }) {
  const t = useT();
  const { online, voice, groups } = useAppState();
  const [removing, setRemoving] = useState<FriendDto | null>(null);

  if (friends.length === 0) {
    return kind === "online" ? (
      <Empty body={t.friends.noneOnline} />
    ) : (
      <Empty
        title={t.friends.noFriendsTitle}
        body={t.friends.noFriendsBody}
        action={
          <Button variant="brand" size="lg" onClick={onAdd}>
            <UserPlus data-icon="inline-start" />
            {t.friends.addFriend}
          </Button>
        }
      />
    );
  }

  const where = (userId: string) => {
    for (const state of Object.values(voice)) {
      if (state.members.some((m) => m.user.id === userId)) {
        const group = groups.find((g) => g.id === state.groupId);
        const channel = group?.channels.find((c) => c.id === state.channelId);
        if (group && channel) return `${channel.name} · ${group.name}`;
      }
    }
    return null;
  };

  return (
    <>
      <SectionTitle>{format(kind === "online" ? t.friends.onlineCount : t.friends.allCount, { count: friends.length })}</SectionTitle>
      <ul>
        {friends.map((f) => {
          const isOnline = online.has(f.user.id);
          const inVoice = where(f.user.id);
          return (
            <Row key={f.friendshipId} testId="friend-row">
              <AvatarWithStatus user={f.user} online={isOnline} size="md" />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">
                  {f.user.name} <span className="font-normal text-muted-foreground">@{f.user.username}</span>
                </span>
                <span className={cn("flex items-center gap-1 truncate text-xs", inVoice ? "text-signal" : "text-muted-foreground")}>
                  {inVoice && <Volume2 className="size-3" />}
                  {inVoice ?? (isOnline ? t.common.online : t.common.offline)}
                </span>
              </span>
              <RowAction label={t.friends.removeFriend} tone="danger" onClick={() => setRemoving(f)}>
                <X />
              </RowAction>
            </Row>
          );
        })}
      </ul>
      <ConfirmDialog
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={t.friends.removeFriend}
        body={format(t.friends.removeConfirm, { username: removing?.user.username ?? "" })}
        confirmLabel={t.common.remove}
        onConfirm={async () => {
          if (removing) await apiFetch(`/api/friends/${removing.friendshipId}`, { method: "DELETE" });
        }}
      />
    </>
  );
}

function PendingList({ requests }: { requests: FriendRequestDto[] }) {
  const t = useT();
  const { refreshFriends } = useAppActions();
  const [busy, setBusy] = useState<string | null>(null);

  async function act(id: string, method: "PATCH" | "DELETE") {
    setBusy(id);
    try {
      await apiFetch(`/api/friends/${id}`, { method });
      await refreshFriends();
    } catch (err) {
      toast.error(errorText(err, t.errors.INTERNAL));
    } finally {
      setBusy(null);
    }
  }

  if (requests.length === 0) return <Empty body={t.friends.noPending} />;
  return (
    <>
      <SectionTitle>{format(t.friends.pendingCount, { count: requests.length })}</SectionTitle>
      <ul>
        {requests.map((r) => (
          <Row key={r.id} testId={`request-${r.direction}`}>
            <AvatarWithStatus user={r.user} online={false} size="md" />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">
                {r.user.name} <span className="font-normal text-muted-foreground">@{r.user.username}</span>
              </span>
              <span className="block text-xs text-muted-foreground">{r.direction === "incoming" ? t.friends.incoming : t.friends.outgoing}</span>
            </span>
            {r.direction === "incoming" && (
              <RowAction label={t.common.accept} tone="accept" onClick={() => void act(r.id, "PATCH")} disabled={busy === r.id} testId="accept-request">
                {busy === r.id ? <Loader2 className="animate-spin" /> : <Check />}
              </RowAction>
            )}
            <RowAction
              label={r.direction === "incoming" ? t.common.decline : t.friends.cancelRequest}
              tone="danger"
              onClick={() => void act(r.id, "DELETE")}
              disabled={busy === r.id}
            >
              <X />
            </RowAction>
          </Row>
        ))}
      </ul>
    </>
  );
}

function InviteList({ invites }: { invites: GroupInviteDto[] }) {
  const t = useT();
  const router = useRouter();
  const { refreshInvites, refreshGroups } = useAppActions();
  const [busy, setBusy] = useState<string | null>(null);

  async function accept(invite: GroupInviteDto) {
    setBusy(invite.id);
    try {
      await apiFetch(`/api/invites/${invite.id}/accept`, { method: "POST" });
      await Promise.all([refreshGroups(), refreshInvites()]);
      toast.success(format(t.invites.joined, { group: invite.group.name }));
      router.push(`/app/${invite.group.id}`);
    } catch (err) {
      toast.error(errorText(err, t.errors.INTERNAL));
    } finally {
      setBusy(null);
    }
  }

  async function decline(invite: GroupInviteDto) {
    setBusy(invite.id);
    try {
      await apiFetch(`/api/invites/${invite.id}`, { method: "DELETE" });
      await refreshInvites();
    } catch (err) {
      toast.error(errorText(err, t.errors.INTERNAL));
    } finally {
      setBusy(null);
    }
  }

  if (invites.length === 0) return <Empty body={t.invites.none} />;
  return (
    <>
      <SectionTitle>{t.invites.title}</SectionTitle>
      <ul>
        {invites.map((invite) => (
          <Row key={invite.id} testId="group-invite">
            <GroupIcon group={invite.group} size="sm" className="size-10 rounded-xl" />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{invite.group.name}</span>
              <span className="block truncate text-xs text-muted-foreground">
                {format(t.invites.invitedBy, { name: invite.inviter.name })} · {format(t.invites.members, { count: invite.group.memberCount })}
              </span>
            </span>
            <Button size="sm" variant="brand" onClick={() => void accept(invite)} disabled={busy === invite.id} data-testid="accept-invite">
              {busy === invite.id && <Loader2 className="animate-spin" data-icon="inline-start" />}
              {t.common.accept}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => void decline(invite)} disabled={busy === invite.id}>
              {t.common.decline}
            </Button>
          </Row>
        ))}
      </ul>
    </>
  );
}

function AddFriend() {
  const t = useT();
  const { me } = useAppState();
  const { refreshFriends } = useAppActions();
  const [value, setValue] = useState("");
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const username = value.trim().replace(/^@/, "").toLowerCase();
    if (!username) return;
    setPending(true);
    setResult(null);
    try {
      const res = await apiFetch<{ status: "sent" | "accepted" }>("/api/friends", { method: "POST", body: { username } });
      setResult({ ok: true, message: format(res.status === "accepted" ? t.friends.nowFriends : t.friends.requestSent, { username }) });
      setValue("");
      await refreshFriends();
    } catch (err) {
      setResult({ ok: false, message: errorText(err, t.errors.INTERNAL) });
    } finally {
      setPending(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(me.username);
      toast.success(t.app.usernameCopied);
    } catch {
      // clipboard unavailable
    }
  }

  return (
    <div className="max-w-2xl" data-testid="add-friend">
      <h2 className="font-display text-lg font-bold">{t.friends.addTitle}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{t.friends.addBody}</p>
      <form
        onSubmit={submit}
        className={cn(
          "mt-4 flex items-center gap-2 rounded-xl border bg-black/30 p-2 ps-4 focus-within:border-violet/60",
          result ? (result.ok ? "border-signal/60" : "border-tally/60") : "border-white/[0.08]",
        )}
      >
        <span className="text-muted-foreground">@</span>
        <input
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setResult(null);
          }}
          placeholder={t.friends.addPlaceholder}
          aria-label={t.friends.addPlaceholder}
          autoCapitalize="none"
          spellCheck={false}
          autoFocus
          maxLength={33}
          className="min-w-0 flex-1 bg-transparent py-1.5 text-[15px] outline-none placeholder:text-muted-foreground"
          data-testid="add-friend-input"
        />
        <Button type="submit" variant="brand" disabled={pending || !value.trim()} data-testid="add-friend-submit">
          {pending && <Loader2 className="animate-spin" data-icon="inline-start" />}
          {t.friends.sendRequest}
        </Button>
      </form>
      {result && (
        <p role="status" className={cn("mt-2 text-sm", result.ok ? "text-signal" : "text-[#ff8f9a]")} data-testid="add-friend-result">
          {result.message}
        </p>
      )}
      <div className="mt-8 flex items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-3">
        <span className="text-sm text-muted-foreground">{t.friends.yourUsername}</span>
        <span className="font-mono text-sm font-semibold">@{me.username}</span>
        <Button size="sm" variant="ghost" className="ms-auto" onClick={() => void copy()}>
          <Copy data-icon="inline-start" />
          {t.common.copy}
        </Button>
      </div>
    </div>
  );
}
