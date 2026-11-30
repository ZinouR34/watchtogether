"use client";

import { useState } from "react";
import { useParticipants } from "@livekit/components-react";
import { Check, Copy, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { ApiError, apiFetch } from "@/lib/api/client";
import { MAX_VIEWERS, ROOM_NAME_MAX_LENGTH } from "@/lib/constants";
import { formatClock, formatRelative } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import type { RoomSettingsDto } from "@/types/api";
import { ConnectionQualityBars } from "./connection-quality";
import { useRoomUi } from "./room-ui-context";

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-white/[0.06] px-4 py-5 last:border-0">
      <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

export function RoomInfoPanel() {
  const t = useT();
  const { isHost } = useRoomUi();
  return (
    <div data-testid="room-info-panel">
      {isHost && <InviteBlock />}
      {isHost ? <SettingsForm /> : <ReadOnlyInfo />}
      <ConnectionBlock />
      {!isHost && (
        <p className="px-4 pb-6 text-xs text-muted-foreground">{t.landing.footerLegal}</p>
      )}
    </div>
  );
}

function InviteBlock() {
  const t = useT();
  const { details, setInviteUrl } = useRoomUi();
  const [copied, setCopied] = useState(false);
  const [resetting, setResetting] = useState(false);

  async function copy() {
    if (!details.inviteUrl) return;
    try {
      await navigator.clipboard.writeText(details.inviteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error(t.errors.INTERNAL);
    }
  }

  async function reset() {
    setResetting(true);
    try {
      const { inviteUrl } = await apiFetch<{ inviteUrl: string }>(`/api/rooms/${details.id}/invite`, { method: "POST" });
      setInviteUrl(inviteUrl);
      toast.success(t.room.regenerateInviteHint);
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : t.errors.INTERNAL);
    } finally {
      setResetting(false);
    }
  }

  return (
    <Block title={t.room.inviteTitle}>
      <p className="mb-3 text-[13px] text-muted-foreground">{t.room.inviteBody}</p>
      <div className="flex gap-2">
        <Input
          readOnly
          value={details.inviteUrl ?? ""}
          onFocus={(e) => e.currentTarget.select()}
          aria-label={t.room.inviteTitle}
          className="h-9 font-mono text-xs"
          data-testid="invite-url"
        />
        <Button variant="brand" size="icon-lg" onClick={copy} aria-label={copied ? t.common.copied : t.common.copy}>
          {copied ? <Check /> : <Copy />}
        </Button>
      </div>
      <Button variant="ghost" size="sm" className="mt-2 text-muted-foreground" onClick={reset} disabled={resetting}>
        {resetting ? <Loader2 className="animate-spin" data-icon="inline-start" /> : <RefreshCw data-icon="inline-start" />}
        {t.room.regenerateInvite}
      </Button>
    </Block>
  );
}

function SettingsForm() {
  const t = useT();
  const { settings, setSettings } = useRoomUi();
  const [name, setName] = useState(settings.name);
  const [capacity, setCapacity] = useState(settings.maxParticipants);
  const [isPrivate, setIsPrivate] = useState(settings.isPrivate);
  const [allowChat, setAllowChat] = useState(settings.allowChat);
  const [allowViewerMic, setAllowViewerMic] = useState(settings.allowViewerMic);
  const [pending, setPending] = useState(false);
  const dirty =
    name !== settings.name ||
    capacity !== settings.maxParticipants ||
    isPrivate !== settings.isPrivate ||
    allowChat !== settings.allowChat ||
    allowViewerMic !== settings.allowViewerMic;

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    try {
      const { room } = await apiFetch<{ room: RoomSettingsDto }>(`/api/rooms/${settings.id}`, {
        method: "PATCH",
        body: { name, maxParticipants: capacity, isPrivate, allowChat, allowViewerMic },
      });
      setSettings(room);
      setName(room.name);
      toast.success(t.room.settingsSaved);
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : t.errors.INTERNAL);
    } finally {
      setPending(false);
    }
  }

  return (
    <Block title={t.room.settingsTitle}>
      <form onSubmit={save} className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <Label htmlFor="room-settings-name">{t.room.roomName}</Label>
          <Input
            id="room-settings-name"
            value={name}
            maxLength={ROOM_NAME_MAX_LENGTH}
            onChange={(e) => setName(e.target.value)}
            className="h-9"
          />
        </div>
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor="room-settings-capacity">{t.room.capacity}</Label>
          <Select value={String(capacity)} onValueChange={(v) => setCapacity(Number(v))}>
            <SelectTrigger id="room-settings-capacity" className="w-20">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Array.from({ length: MAX_VIEWERS }, (_, i) => i + 1).map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {n}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor="room-settings-private">{t.createRoom.privacyPrivate}</Label>
          <Switch id="room-settings-private" checked={isPrivate} onCheckedChange={setIsPrivate} />
        </div>
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor="room-settings-chat">{t.room.allowChat}</Label>
          <Switch id="room-settings-chat" checked={allowChat} onCheckedChange={setAllowChat} data-testid="allow-chat-switch" />
        </div>
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor="room-settings-mic">{t.room.allowViewerMic}</Label>
          <Switch id="room-settings-mic" checked={allowViewerMic} onCheckedChange={setAllowViewerMic} data-testid="allow-mic-switch" />
        </div>
        <p className="text-xs text-muted-foreground">
          {t.room.expiresAt} {formatRelative(settings.expiresAt)} · {formatClock(settings.expiresAt)}
        </p>
        <Button type="submit" variant="secondary" size="lg" disabled={!dirty || pending || !name.trim()} data-testid="save-room-settings">
          {pending && <Loader2 className="animate-spin" data-icon="inline-start" />}
          {t.common.save}
        </Button>
      </form>
    </Block>
  );
}

function ReadOnlyInfo() {
  const t = useT();
  const { settings, details } = useRoomUi();
  const rows = [
    [t.common.host, details.host.name],
    [t.createRoom.privacy, settings.isPrivate ? t.createRoom.privacyPrivate : t.createRoom.privacyLink],
    [t.room.capacity, String(settings.maxParticipants)],
    [t.room.allowChat, settings.allowChat ? "✓" : "—"],
    [t.room.allowViewerMic, settings.allowViewerMic ? "✓" : "—"],
    [t.room.expiresAt, `${formatRelative(settings.expiresAt)} · ${formatClock(settings.expiresAt)}`],
  ];
  return (
    <Block title={t.room.tabsInfo}>
      <dl className="flex flex-col gap-2.5 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="text-end">{value}</dd>
          </div>
        ))}
      </dl>
    </Block>
  );
}

function ConnectionBlock() {
  const t = useT();
  const { room, hostIdentity, isHost } = useRoomUi();
  const participants = useParticipants();
  const host = participants.find((p) => p.identity === hostIdentity);
  return (
    <Block title={t.room.yourConnection}>
      <div className="flex flex-col gap-2.5 text-sm">
        <div className="flex items-center justify-between">
          <span className="text-muted-foreground">{t.room.yourConnection}</span>
          <ConnectionQualityBars participant={room.localParticipant} />
        </div>
        {!isHost && host && (
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">{t.room.hostConnection}</span>
            <ConnectionQualityBars participant={host} />
          </div>
        )}
      </div>
    </Block>
  );
}
