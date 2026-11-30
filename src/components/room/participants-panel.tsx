"use client";

import { useState } from "react";
import { useIsMuted, useIsSpeaking, useParticipants } from "@livekit/components-react";
import { Track, type Participant } from "livekit-client";
import { Mic, MicOff, MoreHorizontal, ShieldBan, UserX, Volume2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Slider } from "@/components/ui/slider";
import { UserAvatar } from "@/components/user-avatar";
import { ApiError, apiFetch } from "@/lib/api/client";
import { format, useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import type { ParticipantDto } from "@/types/api";
import { ConnectionQualityBars } from "./connection-quality";
import { useRoomUi } from "./room-ui-context";

export function ParticipantsPanel() {
  const t = useT();
  const { members } = useRoomUi();
  const live = useParticipants();
  const byIdentity = new Map(live.map((p) => [p.identity, p]));
  const online = members.filter((m) => byIdentity.has(m.userId));
  const offline = members.filter((m) => !byIdentity.has(m.userId));

  return (
    <div className="flex flex-col gap-5 p-3" data-testid="participants-panel">
      <section>
        <h3 className="px-2 pb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {t.participants.online} · {online.length}
        </h3>
        <ul className="flex flex-col gap-0.5">
          {online.map((m) => (
            <LiveMemberRow key={m.userId} member={m} participant={byIdentity.get(m.userId)!} />
          ))}
        </ul>
      </section>
      {offline.length > 0 && (
        <section>
          <h3 className="px-2 pb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t.participants.offline} · {offline.length}
          </h3>
          <ul className="flex flex-col gap-0.5">
            {offline.map((m) => (
              <li key={m.userId} className="flex items-center gap-3 rounded-lg px-2 py-2 opacity-60">
                <UserAvatar userId={m.userId} name={m.name} avatar={m.avatar} size="sm" />
                <MemberName member={m} />
                <HostActions member={m} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function MemberName({ member }: { member: ParticipantDto }) {
  const t = useT();
  const { me } = useRoomUi();
  return (
    <div className="min-w-0 flex-1">
      <p className="truncate text-sm font-medium">
        {member.name}
        {member.userId === me.id && <span className="text-muted-foreground"> ({t.common.you})</span>}
      </p>
      <p className="text-xs text-muted-foreground">
        {member.role === "HOST" ? t.common.host : !member.canSpeak ? t.participants.micDisabled : t.common.viewer}
      </p>
    </div>
  );
}

function LiveMemberRow({ member, participant }: { member: ParticipantDto; participant: Participant }) {
  const t = useT();
  const { me, audio } = useRoomUi();
  const speaking = useIsSpeaking(participant);
  const micMuted = useIsMuted({
    participant,
    source: Track.Source.Microphone,
    publication: participant.getTrackPublication(Track.Source.Microphone),
  });
  const isMe = member.userId === me.id;
  const volume = audio.participantVolumes[member.userId] ?? 1;

  return (
    <li
      className={cn("flex items-center gap-3 rounded-lg px-2 py-2 transition-colors", speaking && "bg-signal/[0.06]")}
      data-testid="participant-row"
      data-identity={member.userId}
      data-speaking={speaking}
    >
      <UserAvatar userId={member.userId} name={member.name} avatar={member.avatar} size="sm" speaking={speaking} />
      <MemberName member={member} />
      <ConnectionQualityBars participant={participant} />
      <span
        className={cn("inline-flex", micMuted ? "text-muted-foreground" : "text-signal")}
        aria-label={micMuted ? t.participants.muted : t.participants.micOn}
        role="img"
      >
        {micMuted ? <MicOff className="size-4" /> : <Mic className="size-4" />}
      </span>
      {!isMe && (
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label={`${t.participants.volume}: ${member.name}`}>
              <Volume2 />
            </Button>
          </PopoverTrigger>
          <PopoverContent side="left" className="w-56 p-3">
            <p className="mb-3 text-xs text-muted-foreground">
              {t.participants.volume} · {Math.round(volume * 100)}%
            </p>
            <Slider
              aria-label={`${t.participants.volume}: ${member.name}`}
              min={0}
              max={100}
              step={1}
              value={[Math.round(volume * 100)]}
              onValueChange={([v]) => audio.setParticipantVolume(member.userId, v / 100)}
            />
          </PopoverContent>
        </Popover>
      )}
      <HostActions member={member} />
    </li>
  );
}

function HostActions({ member }: { member: ParticipantDto }) {
  const t = useT();
  const { isHost, details, refreshMembers } = useRoomUi();
  const [pending, setPending] = useState(false);
  if (!isHost || member.role === "HOST") return null;

  async function run(action: () => Promise<unknown>) {
    setPending(true);
    try {
      await action();
      refreshMembers();
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : t.errors.INTERNAL);
    } finally {
      setPending(false);
    }
  }

  const base = `/api/rooms/${details.id}/participants/${member.userId}`;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" disabled={pending} aria-label={`Manage ${member.name}`} data-testid="participant-actions">
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuItem
          onSelect={() => void run(() => apiFetch(base, { method: "PATCH", body: { canSpeak: !member.canSpeak } }))}
        >
          {member.canSpeak ? <ShieldBan /> : <Mic />}
          {member.canSpeak ? t.participants.mute : t.participants.unmute}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          onSelect={() => {
            if (window.confirm(format(t.participants.removeConfirm, { name: member.name }))) {
              void run(() => apiFetch(base, { method: "DELETE" }));
            }
          }}
          data-testid="remove-participant"
        >
          <UserX />
          {t.participants.remove}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
