"use client";

import Link from "next/link";
import { signOut } from "next-auth/react";
import {
  Headphones,
  HeadphoneOff,
  Loader2,
  LogOut,
  Mic,
  MicOff,
  MonitorUp,
  MonitorX,
  PhoneOff,
  Server,
  Settings,
  Signal,
} from "lucide-react";
import { toast } from "sonner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useVoice } from "@/components/voice/voice-context";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { useAppState } from "./app-state";
import { AvatarWithStatus } from "./sidebar";

function PanelButton({
  label,
  active,
  danger,
  onClick,
  children,
  testId,
}: {
  label: string;
  active?: boolean;
  danger?: boolean;
  onClick?: () => void;
  children: React.ReactNode;
  testId?: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={onClick}
          aria-label={label}
          aria-pressed={active}
          data-testid={testId}
          className={cn(
            "flex size-8 items-center justify-center rounded-md transition-colors [&_svg]:size-[18px]",
            danger ? "text-tally hover:bg-tally/15" : "text-muted-foreground hover:bg-white/[0.08] hover:text-foreground",
          )}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** "Voice connected" card above the user panel, like a call in progress. */
export function VoicePanel() {
  const t = useT();
  const voice = useVoice();
  const { groups } = useAppState();
  if (voice.status === "idle" || !voice.channelId) return null;
  const group = groups.find((g) => g.id === voice.groupId);
  const channel = group?.channels.find((c) => c.id === voice.channelId);
  const sharing = voice.share.status === "live" || voice.share.status === "paused";
  const connected = voice.status === "connected";

  return (
    <div className="border-t border-white/[0.05] bg-[#0d0d14] px-2 py-2" data-testid="voice-panel">
      <div className="flex items-center gap-2 px-1">
        {connected ? <Signal className="size-4 text-signal" /> : <Loader2 className="size-4 animate-spin text-amber-300" />}
        <div className="min-w-0 flex-1">
          <p className={cn("text-[13px] font-semibold", connected ? "text-signal" : "text-amber-300")}>
            {connected ? t.voice.connected : t.voice.connecting}
          </p>
          {group && channel && (
            <Link href={`/app/${group.id}/${channel.id}`} className="block truncate text-xs text-muted-foreground hover:text-foreground hover:underline">
              {channel.name} / {group.name}
            </Link>
          )}
        </div>
        <PanelButton label={t.voice.leave} danger onClick={() => void voice.leave()} testId="voice-disconnect">
          <PhoneOff />
        </PanelButton>
      </div>
      <button
        type="button"
        disabled={!connected || voice.share.status === "starting"}
        onClick={() => void (sharing ? voice.share.stop() : voice.share.start())}
        className={cn(
          "mt-2 flex h-8 w-full items-center justify-center gap-2 rounded-md text-[13px] font-medium transition-colors disabled:opacity-50",
          sharing ? "bg-tally/15 text-[#ff8f9a] hover:bg-tally/25" : "bg-white/[0.06] hover:bg-white/[0.1]",
        )}
        data-testid="panel-share-button"
      >
        {sharing ? <MonitorX className="size-4" /> : <MonitorUp className="size-4" />}
        {sharing ? t.voice.stopSharing : t.voice.shareScreen}
      </button>
    </div>
  );
}

/** Bottom-left: who you are, mic / deafen, settings. */
export function UserPanel() {
  const t = useT();
  const { me, live } = useAppState();
  const voice = useVoice();
  const micOff = voice.muted || voice.deafened;

  async function copyUsername() {
    try {
      await navigator.clipboard.writeText(me.username);
      toast.success(t.app.usernameCopied);
    } catch {
      // clipboard unavailable
    }
  }

  return (
    <div className="flex items-center gap-1 bg-[#0d0d14] px-2 py-2" data-testid="user-panel">
      <button
        type="button"
        onClick={() => void copyUsername()}
        className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-1 py-0.5 text-start hover:bg-white/[0.06]"
        title={t.app.copyUsername}
      >
        <AvatarWithStatus user={me} online={live} />
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold leading-tight">{me.name}</span>
          <span className="block truncate text-xs text-muted-foreground" data-testid="my-username">
            @{me.username}
          </span>
        </span>
      </button>
      <PanelButton label={micOff ? t.voice.unmute : t.voice.mute} active={micOff} danger={micOff} onClick={voice.toggleMute} testId="mute-button">
        {micOff ? <MicOff /> : <Mic />}
      </PanelButton>
      <PanelButton
        label={voice.deafened ? t.voice.undeafen : t.voice.deafen}
        active={voice.deafened}
        danger={voice.deafened}
        onClick={voice.toggleDeafen}
        testId="deafen-button"
      >
        {voice.deafened ? <HeadphoneOff /> : <Headphones />}
      </PanelButton>
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label={t.app.userSettings}
                className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-white/[0.08] hover:text-foreground [&_svg]:size-[18px]"
                data-testid="user-menu"
              >
                <Settings />
              </button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent>{t.app.userSettings}</TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="end" side="top" className="w-52">
          <DropdownMenuLabel className="truncate text-xs font-normal text-muted-foreground">{me.email}</DropdownMenuLabel>
          <DropdownMenuItem asChild>
            <Link href="/app/settings">
              <Settings /> {t.common.settings}
            </Link>
          </DropdownMenuItem>
          {voice.share.desktop && (
            <DropdownMenuItem onSelect={() => void voice.share.desktop?.switchServer()}>
              <Server /> {t.app.switchServer}
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => void signOut({ redirectTo: "/login" })}>
            <LogOut /> {t.common.signOut}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
