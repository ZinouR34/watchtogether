"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Crown, Hash, Loader2, Search, Volume2 } from "lucide-react";
import { toast } from "sonner";
import { FieldError } from "@/components/auth/auth-card";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { UserAvatar } from "@/components/user-avatar";
import { ApiError, apiFetch } from "@/lib/api/client";
import { AVATAR_GRADIENTS, AVATAR_KEYS, type AvatarKey } from "@/lib/avatar";
import { CHANNEL_NAME_MAX_LENGTH, GROUP_NAME_MAX_LENGTH } from "@/lib/constants";
import { format, useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import type { ChannelDto, ChannelTypeDto, GroupSummaryDto } from "@/types/api";
import { useAppActions, useAppState } from "./app-state";
import { GroupIcon } from "./group-icon";

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) return Object.values(error.fields)[0] ?? error.message;
  return fallback;
}

function IconPicker({ value, onChange }: { value: AvatarKey; onChange: (v: AvatarKey) => void }) {
  const t = useT();
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium">{t.groups.icon}</legend>
      <div className="flex flex-wrap gap-2">
        {AVATAR_KEYS.map((key) => (
          <label key={key} className="cursor-pointer">
            <input type="radio" name="group-icon" value={key} checked={value === key} onChange={() => onChange(key)} className="peer sr-only" aria-label={key} />
            <span
              className={cn(
                "flex size-8 items-center justify-center rounded-lg bg-gradient-to-br ring-offset-2 ring-offset-popover peer-focus-visible:ring-2 peer-focus-visible:ring-ring",
                AVATAR_GRADIENTS[key],
                value === key && "ring-2 ring-white",
              )}
            >
              {value === key && <Check className="size-4 text-white" />}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

// --- Create group ------------------------------------------------------------------

export function CreateGroupDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useT();
  const router = useRouter();
  const { refreshGroups } = useAppActions();
  const [name, setName] = useState("");
  const [icon, setIcon] = useState<AvatarKey>("violet");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(undefined);
    try {
      const { group } = await apiFetch<{ group: GroupSummaryDto }>("/api/groups", { method: "POST", body: { name, icon } });
      await refreshGroups();
      onOpenChange(false);
      setName("");
      toast.success(t.groups.created);
      const first = group.channels.find((c) => c.type === "TEXT");
      router.push(first ? `/app/${group.id}/${first.id}` : `/app/${group.id}`);
    } catch (err) {
      setError(errorMessage(err, t.errors.INTERNAL));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[440px]">
        <form onSubmit={submit} className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle>{t.groups.createTitle}</DialogTitle>
            <DialogDescription>{t.groups.createBody}</DialogDescription>
          </DialogHeader>
          <div className="flex items-center gap-4">
            <GroupIcon group={{ id: "preview", name: name || "?", icon }} size="lg" />
            <div className="flex flex-1 flex-col gap-2">
              <Label htmlFor="group-name">{t.groups.name}</Label>
              <Input
                id="group-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t.groups.namePlaceholder}
                maxLength={GROUP_NAME_MAX_LENGTH}
                autoFocus
                aria-invalid={!!error}
                className="h-10"
                data-testid="group-name-input"
              />
            </div>
          </div>
          <IconPicker value={icon} onChange={setIcon} />
          <FieldError id="group-error" message={error} />
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              {t.common.cancel}
            </Button>
            <Button type="submit" variant="brand" disabled={pending || !name.trim()} data-testid="create-group-submit">
              {pending && <Loader2 className="animate-spin" data-icon="inline-start" />}
              {t.common.create}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// --- Create / rename channel ---------------------------------------------------------

export function CreateChannelDialog({
  group,
  initialType,
  open,
  onOpenChange,
}: {
  group: GroupSummaryDto;
  initialType: ChannelTypeDto;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const router = useRouter();
  const { refreshGroups } = useAppActions();
  const [type, setType] = useState<ChannelTypeDto>(initialType);
  const [name, setName] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const [lastOpen, setLastOpen] = useState(open);
  // Reset the form each time the dialog opens (with the section's channel type).
  if (open !== lastOpen) {
    setLastOpen(open);
    if (open) {
      setType(initialType);
      setName("");
      setError(undefined);
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(undefined);
    try {
      const { channel } = await apiFetch<{ channel: ChannelDto }>(`/api/groups/${group.id}/channels`, {
        method: "POST",
        body: { name, type },
      });
      await refreshGroups();
      onOpenChange(false);
      if (channel.type === "TEXT") router.push(`/app/${group.id}/${channel.id}`);
    } catch (err) {
      setError(errorMessage(err, t.errors.INTERNAL));
    } finally {
      setPending(false);
    }
  }

  const types: { id: ChannelTypeDto; label: string; hint: string; icon: React.ReactNode }[] = [
    { id: "TEXT", label: t.channels.text, hint: t.channels.textHint, icon: <Hash className="size-5" /> },
    { id: "VOICE", label: t.channels.voice, hint: t.channels.voiceHint, icon: <Volume2 className="size-5" /> },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[440px]">
        <form onSubmit={submit} className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle>{t.channels.createTitle}</DialogTitle>
            <DialogDescription>{group.name}</DialogDescription>
          </DialogHeader>
          <fieldset>
            <legend className="mb-2 text-sm font-medium">{t.channels.type}</legend>
            <div className="flex flex-col gap-1.5" role="radiogroup">
              {types.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={type === option.id}
                  onClick={() => setType(option.id)}
                  className={cn(
                    "flex items-center gap-3 rounded-lg border px-3 py-2.5 text-start transition-colors",
                    type === option.id ? "border-violet/60 bg-violet/10" : "border-white/[0.08] hover:border-white/[0.16]",
                  )}
                >
                  <span className="text-muted-foreground">{option.icon}</span>
                  <span>
                    <span className="block text-sm font-medium">{option.label}</span>
                    <span className="block text-xs text-muted-foreground">{option.hint}</span>
                  </span>
                </button>
              ))}
            </div>
          </fieldset>
          <div className="flex flex-col gap-2">
            <Label htmlFor="channel-name">{t.channels.name}</Label>
            <div className="relative">
              <span className="pointer-events-none absolute inset-y-0 start-3 flex items-center text-muted-foreground">
                {type === "TEXT" ? <Hash className="size-4" /> : <Volume2 className="size-4" />}
              </span>
              <Input
                id="channel-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={type === "TEXT" ? t.channels.textPlaceholder : t.channels.voicePlaceholder}
                maxLength={CHANNEL_NAME_MAX_LENGTH + 10}
                autoFocus
                aria-invalid={!!error}
                className="h-10 ps-9"
                data-testid="channel-name-input"
              />
            </div>
            <FieldError id="channel-error" message={error} />
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              {t.common.cancel}
            </Button>
            <Button type="submit" variant="brand" disabled={pending || !name.trim()} data-testid="create-channel-submit">
              {pending && <Loader2 className="animate-spin" data-icon="inline-start" />}
              {t.common.create}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function RenameChannelDialog({
  channel,
  onOpenChange,
}: {
  channel: ChannelDto | null;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const { refreshGroups } = useAppActions();
  const [name, setName] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const [current, setCurrent] = useState<string | null>(null);
  if ((channel?.id ?? null) !== current) {
    setCurrent(channel?.id ?? null);
    setName(channel?.name ?? "");
    setError(undefined);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!channel) return;
    setPending(true);
    setError(undefined);
    try {
      await apiFetch(`/api/channels/${channel.id}`, { method: "PATCH", body: { name } });
      await refreshGroups();
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err, t.errors.INTERNAL));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={!!channel} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[400px]">
        <form onSubmit={submit} className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle>{t.channels.renameTitle}</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Label htmlFor="rename-channel">{t.channels.name}</Label>
            <Input id="rename-channel" value={name} onChange={(e) => setName(e.target.value)} autoFocus aria-invalid={!!error} className="h-10" />
            <FieldError id="rename-error" message={error} />
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              {t.common.cancel}
            </Button>
            <Button type="submit" variant="brand" disabled={pending || !name.trim()}>
              {pending && <Loader2 className="animate-spin" data-icon="inline-start" />}
              {t.common.save}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// --- Confirm ---------------------------------------------------------------------------

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  body,
  confirmLabel,
  onConfirm,
  testId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  body: string;
  confirmLabel: string;
  onConfirm: () => Promise<void>;
  testId?: string;
}) {
  const t = useT();
  const [pending, setPending] = useState(false);
  async function confirm() {
    setPending(true);
    try {
      await onConfirm();
      onOpenChange(false);
    } catch (err) {
      toast.error(errorMessage(err, t.errors.INTERNAL));
    } finally {
      setPending(false);
    }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[420px]">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{body}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            {t.common.cancel}
          </Button>
          <Button type="button" variant="destructive" onClick={() => void confirm()} disabled={pending} data-testid={testId}>
            {pending && <Loader2 className="animate-spin" data-icon="inline-start" />}
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// --- Group actions -------------------------------------------------------------------------

export function useGroupActions(group: GroupSummaryDto | null) {
  const router = useRouter();
  const { refreshGroups } = useAppActions();
  return useMemo(
    () => ({
      async leaveGroup() {
        if (!group) return;
        await apiFetch(`/api/groups/${group.id}/leave`, { method: "POST" });
        router.push("/app");
        await refreshGroups();
      },
      async deleteGroup() {
        if (!group) return;
        await apiFetch(`/api/groups/${group.id}`, { method: "DELETE" });
        router.push("/app");
        await refreshGroups();
      },
      async deleteChannel(channel: ChannelDto) {
        await apiFetch(`/api/channels/${channel.id}`, { method: "DELETE" });
        await refreshGroups();
        if (group && window.location.pathname.endsWith(`/${channel.id}`)) router.push(`/app/${group.id}`);
      },
    }),
    [group, refreshGroups, router],
  );
}

// --- Invite friends ------------------------------------------------------------------------

export function InviteFriendsDialog({
  group,
  open,
  onOpenChange,
}: {
  group: GroupSummaryDto;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const { friends, details, online } = useAppState();
  const { loadGroupDetails } = useAppActions();
  const [query, setQuery] = useState("");
  const [pendingId, setPendingId] = useState<string | null>(null);
  const info = details[group.id];
  const memberIds = new Set(info?.members.map((m) => m.user.id) ?? []);
  const invited = new Set(info?.invitedUserIds ?? []);
  const q = query.trim().toLowerCase();
  const list = friends.filter((f) => !q || f.user.name.toLowerCase().includes(q) || f.user.username.includes(q));

  async function invite(userId: string) {
    setPendingId(userId);
    try {
      await apiFetch(`/api/groups/${group.id}/invites`, { method: "POST", body: { userId } });
      await loadGroupDetails(group.id);
    } catch (err) {
      toast.error(errorMessage(err, t.errors.INTERNAL));
    } finally {
      setPendingId(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[440px]" data-testid="invite-dialog">
        <DialogHeader>
          <DialogTitle>{format(t.groups.inviteTitle, { group: group.name })}</DialogTitle>
          <DialogDescription>{t.groups.inviteBody}</DialogDescription>
        </DialogHeader>
        {friends.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-white/10 px-6 py-8 text-center">
            <p className="text-sm text-muted-foreground">{t.groups.noFriendsToInvite}</p>
            <Button asChild variant="brand" size="lg" onClick={() => onOpenChange(false)}>
              <Link href="/app">{t.groups.goToFriends}</Link>
            </Button>
          </div>
        ) : (
          <>
            <div className="relative">
              <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t.groups.inviteSearch} className="h-10 ps-9" aria-label={t.groups.inviteSearch} />
            </div>
            <ul className="-mx-2 flex max-h-80 flex-col overflow-y-auto">
              {list.map((f) => {
                const state = memberIds.has(f.user.id) ? "member" : invited.has(f.user.id) ? "invited" : "none";
                return (
                  <li key={f.user.id} className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-white/[0.03]" data-testid="invite-row" data-username={f.user.username}>
                    <span className="relative">
                      <UserAvatar userId={f.user.id} name={f.user.name} avatar={f.user.avatar} size="sm" />
                      {online.has(f.user.id) && <span className="absolute -bottom-0.5 -end-0.5 size-3 rounded-full border-2 border-popover bg-signal" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{f.user.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">@{f.user.username}</span>
                    </span>
                    {state === "none" ? (
                      <Button size="sm" variant="secondary" disabled={pendingId === f.user.id || !info} onClick={() => void invite(f.user.id)} data-testid="invite-friend">
                        {pendingId === f.user.id && <Loader2 className="animate-spin" data-icon="inline-start" />}
                        {t.groups.inviteButton}
                      </Button>
                    ) : (
                      <span className="text-xs font-medium text-muted-foreground">{state === "member" ? t.groups.member : t.groups.invited}</span>
                    )}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

// --- Group settings ----------------------------------------------------------------------

export function GroupSettingsDialog({
  group,
  open,
  onOpenChange,
}: {
  group: GroupSummaryDto;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const { details, me } = useAppState();
  const { refreshGroups, loadGroupDetails } = useAppActions();
  const [name, setName] = useState(group.name);
  const [icon, setIcon] = useState<AvatarKey>(group.icon as AvatarKey);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const [removing, setRemoving] = useState<string | null>(null);
  const [lastOpen, setLastOpen] = useState(open);
  if (open !== lastOpen) {
    setLastOpen(open);
    if (open) {
      setName(group.name);
      setIcon(group.icon as AvatarKey);
      setError(undefined);
    }
  }
  const members = details[group.id]?.members ?? [];

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(undefined);
    try {
      await apiFetch(`/api/groups/${group.id}`, { method: "PATCH", body: { name, icon } });
      await refreshGroups();
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err, t.errors.INTERNAL));
    } finally {
      setPending(false);
    }
  }

  async function remove(userId: string) {
    setRemoving(userId);
    try {
      await apiFetch(`/api/groups/${group.id}/members/${userId}`, { method: "DELETE" });
      await loadGroupDetails(group.id);
    } catch (err) {
      toast.error(errorMessage(err, t.errors.INTERNAL));
    } finally {
      setRemoving(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>{t.groups.settingsTitle}</DialogTitle>
          <DialogDescription>{group.name}</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="flex flex-col gap-4">
          <div className="flex items-center gap-4">
            <GroupIcon group={{ id: group.id, name: name || group.name, icon }} size="lg" />
            <div className="flex flex-1 flex-col gap-2">
              <Label htmlFor="settings-group-name">{t.groups.name}</Label>
              <Input id="settings-group-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={GROUP_NAME_MAX_LENGTH} className="h-10" />
            </div>
          </div>
          <IconPicker value={icon} onChange={setIcon} />
          <FieldError id="settings-error" message={error} />
          <div>
            <Button type="submit" variant="brand" disabled={pending || !name.trim()}>
              {pending && <Loader2 className="animate-spin" data-icon="inline-start" />}
              {t.common.save}
            </Button>
          </div>
        </form>
        <div className="mt-2 border-t border-white/[0.06] pt-4">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {format(t.groups.membersTitle, { count: members.length })}
          </h3>
          <ul className="flex max-h-64 flex-col overflow-y-auto">
            {members.map((m) => (
              <li key={m.user.id} className="flex items-center gap-3 rounded-lg px-1 py-1.5">
                <UserAvatar userId={m.user.id} name={m.user.name} avatar={m.user.avatar} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 truncate text-sm font-medium">
                    {m.user.name}
                    {m.role === "OWNER" && <Crown className="size-3.5 text-amber-300" aria-label={t.groups.owner} />}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">@{m.user.username}</span>
                </span>
                {m.role !== "OWNER" && m.user.id !== me.id && (
                  <Button size="sm" variant="ghost" className="text-tally hover:text-tally" disabled={removing === m.user.id} onClick={() => void remove(m.user.id)}>
                    {removing === m.user.id && <Loader2 className="animate-spin" data-icon="inline-start" />}
                    {t.common.remove}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </div>
      </DialogContent>
    </Dialog>
  );
}
