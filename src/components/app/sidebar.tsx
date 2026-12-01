"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useSpeakingParticipants } from "@livekit/components-react";
import {
  ChevronDown,
  HeadphoneOff,
  Hash,
  LogOut,
  MicOff,
  Plus,
  Settings,
  Settings2,
  Trash2,
  UserPlus,
  Users,
  Volume2,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { UserAvatar } from "@/components/user-avatar";
import { useVoice } from "@/components/voice/voice-context";
import { format, useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import type { ChannelDto, ChannelTypeDto, GroupSummaryDto, VoiceMemberDto } from "@/types/api";
import { useAppActions, useAppState } from "./app-state";
import {
  ConfirmDialog,
  CreateChannelDialog,
  GroupSettingsDialog,
  InviteFriendsDialog,
  RenameChannelDialog,
  useGroupActions,
} from "./dialogs";

function StatusDot({ online, className }: { online: boolean; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "absolute -bottom-0.5 -end-0.5 size-3.5 rounded-full border-[3px] border-charcoal",
        online ? "bg-signal" : "bg-zinc-500",
        className,
      )}
    />
  );
}

export function AvatarWithStatus({
  user,
  online,
  size = "sm",
}: {
  user: { id: string; name: string; avatar: string };
  online: boolean;
  size?: "xs" | "sm" | "md";
}) {
  return (
    <span className="relative inline-flex shrink-0">
      <UserAvatar userId={user.id} name={user.name} avatar={user.avatar} size={size} />
      <StatusDot online={online} className={size === "xs" ? "size-3 border-2" : undefined} />
    </span>
  );
}

// --- Home (friends) sidebar -----------------------------------------------------

export function HomeSidebar() {
  const t = useT();
  const pathname = usePathname();
  const { friends, online, requests, invites, voice, groups } = useAppState();
  const pending = requests.filter((r) => r.direction === "incoming").length + invites.length;
  const onlineFriends = friends.filter((f) => online.has(f.user.id));

  /** Where a friend is talking right now (only for groups we share). */
  const voiceOf = (userId: string) => {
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
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-12 shrink-0 items-center border-b border-black/40 px-4 shadow-[0_1px_0_rgb(255_255_255/0.03)]">
        <h2 className="font-display text-[15px] font-bold">{t.common.appName}</h2>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
        <Link
          href="/app"
          className={cn(
            "flex items-center gap-3 rounded-md px-2.5 py-2 text-[15px] font-medium transition-colors",
            pathname === "/app" ? "bg-white/[0.08] text-foreground" : "text-muted-foreground hover:bg-white/[0.04] hover:text-foreground",
          )}
        >
          <Users className="size-5" />
          <span className="flex-1">{t.friends.title}</span>
          {pending > 0 && (
            <span className="flex min-w-5 items-center justify-center rounded-full bg-tally px-1.5 text-[11px] font-bold text-white tabular">
              {pending}
            </span>
          )}
        </Link>

        <h3 className="mt-5 mb-1 px-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          {format(t.friends.onlineCount, { count: onlineFriends.length })}
        </h3>
        <ul className="flex flex-col gap-0.5">
          {onlineFriends.map((f) => {
            const where = voiceOf(f.user.id);
            return (
              <li key={f.user.id} className="flex items-center gap-2.5 rounded-md px-2.5 py-1.5 hover:bg-white/[0.04]">
                <AvatarWithStatus user={f.user} online />
                <span className="min-w-0">
                  <span className="block truncate text-sm">{f.user.name}</span>
                  {where && (
                    <span className="flex items-center gap-1 truncate text-[11px] text-signal">
                      <Volume2 className="size-3 shrink-0" />
                      <span className="truncate">{where}</span>
                    </span>
                  )}
                </span>
              </li>
            );
          })}
          {onlineFriends.length === 0 && <li className="px-2.5 py-1 text-xs text-muted-foreground">{t.friends.noneOnline}</li>}
        </ul>
      </div>
    </div>
  );
}

// --- Group sidebar ---------------------------------------------------------------

type DialogState =
  | { kind: "invite" }
  | { kind: "settings" }
  | { kind: "create"; type: ChannelTypeDto }
  | { kind: "rename"; channel: ChannelDto }
  | { kind: "delete-channel"; channel: ChannelDto }
  | { kind: "leave" }
  | { kind: "delete-group" }
  | null;

export function GroupSidebar({ groupId }: { groupId: string }) {
  const t = useT();
  const { groups, details } = useAppState();
  const { loadGroupDetails } = useAppActions();
  const [dialog, setDialog] = useState<DialogState>(null);
  const group = groups.find((g) => g.id === groupId);
  const actions = useGroupActions(group ?? null);

  useEffect(() => {
    if (group && !details[groupId]) void loadGroupDetails(groupId);
  }, [details, group, groupId, loadGroupDetails]);

  if (!group) return <div className="min-h-0 flex-1" />;
  const isOwner = group.role === "OWNER";
  const text = group.channels.filter((c) => c.type === "TEXT");
  const voiceChannels = group.channels.filter((c) => c.type === "VOICE");

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-12 shrink-0 items-center border-b border-black/40 shadow-[0_1px_0_rgb(255_255_255/0.03)]">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="flex h-full min-w-0 flex-1 items-center gap-1 px-4 text-start hover:bg-white/[0.04]"
              data-testid="group-menu"
            >
              <span className="truncate font-display text-[15px] font-bold">{group.name}</span>
              <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56">
            <DropdownMenuItem onSelect={() => setDialog({ kind: "invite" })} className="text-[#b9b0ff]">
              <UserPlus /> {t.groups.invite}
            </DropdownMenuItem>
            {isOwner && (
              <>
                <DropdownMenuItem onSelect={() => setDialog({ kind: "settings" })} data-testid="group-settings-item">
                  <Settings /> {t.groups.settingsTitle}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setDialog({ kind: "create", type: "TEXT" })}>
                  <Plus /> {t.groups.createChannel}
                </DropdownMenuItem>
              </>
            )}
            <DropdownMenuSeparator />
            {isOwner ? (
              <DropdownMenuItem variant="destructive" onSelect={() => setDialog({ kind: "delete-group" })}>
                <Trash2 /> {t.groups.deleteGroup}
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem variant="destructive" onSelect={() => setDialog({ kind: "leave" })} data-testid="leave-group-item">
                <LogOut /> {t.groups.leave}
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => setDialog({ kind: "invite" })}
              aria-label={t.groups.invite}
              data-testid="invite-button"
              className="me-2 rounded-md p-1.5 text-muted-foreground hover:bg-white/[0.06] hover:text-foreground"
            >
              <UserPlus className="size-[18px]" />
            </button>
          </TooltipTrigger>
          <TooltipContent>{t.groups.invite}</TooltipContent>
        </Tooltip>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        <ChannelSection
          title={t.groups.textChannels}
          canCreate={isOwner}
          onCreate={() => setDialog({ kind: "create", type: "TEXT" })}
        >
          {text.map((c) => (
            <TextChannelRow key={c.id} group={group} channel={c} isOwner={isOwner} onDialog={setDialog} />
          ))}
        </ChannelSection>
        <ChannelSection
          title={t.groups.voiceChannels}
          canCreate={isOwner}
          onCreate={() => setDialog({ kind: "create", type: "VOICE" })}
        >
          {voiceChannels.map((c) => (
            <VoiceChannelRow key={c.id} group={group} channel={c} isOwner={isOwner} onDialog={setDialog} />
          ))}
        </ChannelSection>
      </div>

      <InviteFriendsDialog group={group} open={dialog?.kind === "invite"} onOpenChange={(o) => !o && setDialog(null)} />
      <GroupSettingsDialog group={group} open={dialog?.kind === "settings"} onOpenChange={(o) => !o && setDialog(null)} />
      <CreateChannelDialog
        group={group}
        initialType={dialog?.kind === "create" ? dialog.type : "TEXT"}
        open={dialog?.kind === "create"}
        onOpenChange={(o) => !o && setDialog(null)}
      />
      <RenameChannelDialog
        channel={dialog?.kind === "rename" ? dialog.channel : null}
        onOpenChange={(o) => !o && setDialog(null)}
      />
      <ConfirmDialog
        open={dialog?.kind === "delete-channel"}
        onOpenChange={(o) => !o && setDialog(null)}
        title={t.common.delete}
        body={
          dialog?.kind === "delete-channel"
            ? format(dialog.channel.type === "TEXT" ? t.channels.deleteConfirm : t.channels.deleteVoiceConfirm, {
                name: dialog.channel.name,
              })
            : ""
        }
        confirmLabel={t.common.delete}
        onConfirm={() => (dialog?.kind === "delete-channel" ? actions.deleteChannel(dialog.channel) : Promise.resolve())}
      />
      <ConfirmDialog
        open={dialog?.kind === "leave"}
        onOpenChange={(o) => !o && setDialog(null)}
        title={t.groups.leave}
        body={format(t.groups.leaveConfirm, { group: group.name })}
        confirmLabel={t.groups.leave}
        onConfirm={actions.leaveGroup}
        testId="confirm-leave"
      />
      <ConfirmDialog
        open={dialog?.kind === "delete-group"}
        onOpenChange={(o) => !o && setDialog(null)}
        title={t.groups.deleteGroup}
        body={format(t.groups.deleteConfirm, { group: group.name })}
        confirmLabel={t.groups.deleteGroup}
        onConfirm={actions.deleteGroup}
        testId="confirm-delete-group"
      />
    </div>
  );
}

function ChannelSection({
  title,
  canCreate,
  onCreate,
  children,
}: {
  title: string;
  canCreate: boolean;
  onCreate: () => void;
  children: React.ReactNode;
}) {
  const t = useT();
  return (
    <section className="mt-4">
      <div className="group/section mb-1 flex items-center justify-between px-1">
        <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>
        {canCreate && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={onCreate}
                aria-label={`${t.groups.createChannel}: ${title}`}
                className="rounded p-0.5 text-muted-foreground hover:text-foreground"
              >
                <Plus className="size-4" />
              </button>
            </TooltipTrigger>
            <TooltipContent>{t.groups.createChannel}</TooltipContent>
          </Tooltip>
        )}
      </div>
      <ul className="flex flex-col gap-px">{children}</ul>
    </section>
  );
}

function ChannelMenu({
  channel,
  onDialog,
}: {
  channel: ChannelDto;
  onDialog: (d: DialogState) => void;
}) {
  const t = useT();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={t.channels.channelSettings}
          className="rounded p-0.5 text-muted-foreground opacity-0 hover:text-foreground focus-visible:opacity-100 group-hover/channel:opacity-100 data-[state=open]:opacity-100"
        >
          <Settings2 className="size-3.5" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuItem onSelect={() => onDialog({ kind: "rename", channel })}>{t.common.rename}</DropdownMenuItem>
        <DropdownMenuItem variant="destructive" onSelect={() => onDialog({ kind: "delete-channel", channel })}>
          {t.common.delete}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function TextChannelRow({
  group,
  channel,
  isOwner,
  onDialog,
}: {
  group: GroupSummaryDto;
  channel: ChannelDto;
  isOwner: boolean;
  onDialog: (d: DialogState) => void;
}) {
  const pathname = usePathname();
  const { unread } = useAppState();
  const href = `/app/${group.id}/${channel.id}`;
  const active = pathname === href;
  const count = unread[channel.id] ?? 0;
  return (
    <li className="group/channel relative">
      {count > 0 && !active && <span className="absolute -start-2 top-1/2 h-2 w-1 -translate-y-1/2 rounded-e-full bg-white" />}
      <div
        className={cn(
          "flex items-center gap-1.5 rounded-md pe-1.5 transition-colors",
          active ? "bg-white/[0.08] text-foreground" : "text-muted-foreground hover:bg-white/[0.04] hover:text-foreground",
          count > 0 && !active && "font-semibold text-foreground",
        )}
      >
        <Link href={href} className="flex min-w-0 flex-1 items-center gap-1.5 py-1.5 ps-2" data-testid="text-channel-link">
          <Hash className="size-[18px] shrink-0 opacity-70" />
          <span className="truncate text-[15px]">{channel.name}</span>
        </Link>
        {isOwner && <ChannelMenu channel={channel} onDialog={onDialog} />}
      </div>
    </li>
  );
}

function VoiceChannelRow({
  group,
  channel,
  isOwner,
  onDialog,
}: {
  group: GroupSummaryDto;
  channel: ChannelDto;
  isOwner: boolean;
  onDialog: (d: DialogState) => void;
}) {
  const t = useT();
  const router = useRouter();
  const pathname = usePathname();
  const voice = useVoice();
  const { voice: voiceStates } = useAppState();
  const href = `/app/${group.id}/${channel.id}`;
  const active = pathname === href;
  const members = voiceStates[channel.id]?.members ?? [];
  const mine = voice.channelId === channel.id && voice.status !== "idle";

  return (
    <li className="group/channel">
      <div
        className={cn(
          "flex items-center gap-1.5 rounded-md pe-1.5 transition-colors",
          active ? "bg-white/[0.08] text-foreground" : "text-muted-foreground hover:bg-white/[0.04] hover:text-foreground",
          mine && "text-foreground",
        )}
      >
        <button
          type="button"
          onClick={() => {
            router.push(href);
            void voice.join(channel.id);
          }}
          className="flex min-w-0 flex-1 items-center gap-1.5 py-1.5 ps-2 text-start"
          data-testid="voice-channel-link"
          aria-label={`${t.voice.join}: ${channel.name}`}
        >
          <Volume2 className={cn("size-[18px] shrink-0 opacity-70", mine && "text-signal opacity-100")} />
          <span className="truncate text-[15px]">{channel.name}</span>
        </button>
        {isOwner && <ChannelMenu channel={channel} onDialog={onDialog} />}
      </div>
      {members.length > 0 && <VoiceMembers members={members} speakingEnabled={mine && voice.status === "connected"} />}
    </li>
  );
}

function VoiceMembers({ members, speakingEnabled }: { members: VoiceMemberDto[]; speakingEnabled: boolean }) {
  return (
    <ul className="mb-1 ms-7 flex flex-col gap-px" data-testid="voice-members">
      {speakingEnabled ? <SpeakingList members={members} /> : members.map((m) => <VoiceMemberRow key={m.user.id} member={m} speaking={false} />)}
    </ul>
  );
}

/** Only for the channel we're in: LiveKit tells us who is speaking. */
function SpeakingList({ members }: { members: VoiceMemberDto[] }) {
  const speaking = new Set(useSpeakingParticipants().map((p) => p.identity));
  return members.map((m) => <VoiceMemberRow key={m.user.id} member={m} speaking={speaking.has(m.user.id)} />);
}

function VoiceMemberRow({ member, speaking }: { member: VoiceMemberDto; speaking: boolean }) {
  const t = useT();
  return (
    <li className="flex items-center gap-2 rounded-md px-1.5 py-1 text-sm text-muted-foreground hover:bg-white/[0.04]" data-identity={member.user.id}>
      <UserAvatar userId={member.user.id} name={member.user.name} avatar={member.user.avatar} size="xs" speaking={speaking} />
      <span className={cn("min-w-0 flex-1 truncate", speaking && "text-foreground")}>{member.user.name}</span>
      {member.sharing && (
        <span className="rounded bg-tally px-1 text-[10px] font-bold uppercase text-white" data-testid="live-indicator">
          {t.voice.live}
        </span>
      )}
      {member.deafened ? (
        <HeadphoneOff className="size-3.5 shrink-0" aria-label={t.voice.deafened} />
      ) : (
        member.muted && <MicOff className="size-3.5 shrink-0" aria-label={t.voice.muted} />
      )}
    </li>
  );
}
