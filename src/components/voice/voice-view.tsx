"use client";

import { useRef, useState, type RefObject } from "react";
import {
  useAudioPlayback,
  useIsMuted,
  useIsSpeaking,
  useParticipants,
  useTracks,
  VideoTrack,
  type TrackReference,
} from "@livekit/components-react";
import { Track, type Participant } from "livekit-client";
import {
  Headphones,
  HeadphoneOff,
  Loader2,
  Maximize,
  Mic,
  MicOff,
  Minimize,
  MonitorUp,
  MonitorX,
  Pause,
  PhoneOff,
  Play,
  Volume2,
} from "lucide-react";
import { useAppState } from "@/components/app/app-state";
import { Button } from "@/components/ui/button";
import { AudioSettingsPopover } from "@/components/streaming/audio-settings-popover";
import { QualityPopover } from "@/components/streaming/quality-popover";
import { UserAvatar } from "@/components/user-avatar";
import { useFrozenCapture } from "@/hooks/use-frozen-capture";
import { useFullscreen } from "@/hooks/use-fullscreen";
import { formatStats, useVideoStats } from "@/hooks/use-video-stats";
import { format, useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import type { ChannelDto, GroupSummaryDto } from "@/types/api";
import { ControlButton } from "./control-button";
import { useVoice } from "./voice-context";

export function VoiceChannelView({ group, channel }: { group: GroupSummaryDto; channel: ChannelDto }) {
  const t = useT();
  const voice = useVoice();
  const here = voice.channelId === channel.id && voice.status !== "idle";

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-black" data-testid="voice-channel">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-white/[0.05] px-4 ps-12 md:ps-4">
        <Volume2 className="size-5 shrink-0 text-muted-foreground" />
        <h1 className="truncate font-display text-[15px] font-bold">{channel.name}</h1>
        <span className="truncate text-sm text-muted-foreground">· {group.name}</span>
      </header>
      {!here ? (
        <VoiceLobby channel={channel} />
      ) : voice.status === "connecting" ? (
        <div className="flex flex-1 items-center justify-center gap-3 text-sm text-muted-foreground" role="status">
          <Loader2 className="size-5 animate-spin" />
          {t.voice.connecting}
        </div>
      ) : (
        <>
          <VoiceStage />
          <VoiceControls />
        </>
      )}
    </div>
  );
}

function VoiceLobby({ channel }: { channel: ChannelDto }) {
  const t = useT();
  const voice = useVoice();
  const { voice: states } = useAppState();
  const members = states[channel.id]?.members ?? [];
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-6 p-6 text-center">
      <div>
        <p className="font-display text-2xl font-bold">{format(t.voice.emptyTitle, { name: channel.name })}</p>
        <p className="mt-2 max-w-md text-sm text-muted-foreground">{members.length ? t.voice.inChannel : t.voice.emptyBody}</p>
      </div>
      {members.length > 0 && (
        <ul className="flex flex-wrap justify-center gap-4">
          {members.map((m) => (
            <li key={m.user.id} className="flex flex-col items-center gap-2">
              <UserAvatar userId={m.user.id} name={m.user.name} avatar={m.user.avatar} size="lg" />
              <span className="text-xs text-muted-foreground">{m.user.name}</span>
            </li>
          ))}
        </ul>
      )}
      <Button variant="brand" size="xl" onClick={() => void voice.join(channel.id)} data-testid="join-voice">
        <Volume2 data-icon="inline-start" />
        {t.voice.join}
      </Button>
    </div>
  );
}

function metadataAvatar(participant: Participant): string | null {
  try {
    const value = JSON.parse(participant.metadata ?? "{}") as { avatar?: unknown };
    return typeof value.avatar === "string" ? value.avatar : null;
  } catch {
    return null;
  }
}

/**
 * Everyone in the channel as tiles; screen shares get the big spot (click any
 * tile to focus it). Like sitting in the same room in front of one screen.
 */
function VoiceStage() {
  const t = useT();
  const voice = useVoice();
  const participants = useParticipants();
  const shares = useTracks([{ source: Track.Source.ScreenShare, withPlaceholder: false }], { onlySubscribed: false }).filter(
    (ref): ref is TrackReference => !!ref.publication,
  );
  const { canPlayAudio, startAudio } = useAudioPlayback(voice.room);
  const [focus, setFocus] = useState<string | null>(null);

  const focused = shares.find((s) => s.participant.identity === focus) ?? shares[0];
  const others = shares.filter((s) => s !== focused);

  return (
    <div className="relative flex min-h-0 flex-1 flex-col gap-3 p-4" data-testid="voice-stage">
      {focused ? (
        <>
          <div className="min-h-0 flex-1">
            <ShareTile trackRef={focused} large />
          </div>
          <div className="flex h-28 shrink-0 gap-3 overflow-x-auto">
            {others.map((ref) => (
              <button key={ref.participant.identity} type="button" className="aspect-video h-full shrink-0" onClick={() => setFocus(ref.participant.identity)} aria-label={t.voice.focus}>
                <ShareTile trackRef={ref} />
              </button>
            ))}
            {participants.map((p) => (
              <div key={p.identity} className="aspect-video h-full shrink-0">
                <PersonTile participant={p} compact />
              </div>
            ))}
          </div>
        </>
      ) : (
        <div
          className={cn(
            "grid min-h-0 flex-1 content-center gap-3",
            participants.length <= 1 && "mx-auto w-full max-w-4xl grid-cols-1",
            participants.length === 2 && "grid-cols-1 md:grid-cols-2",
            participants.length >= 3 && participants.length <= 4 && "grid-cols-2",
            participants.length > 4 && "grid-cols-2 lg:grid-cols-3",
          )}
        >
          {participants.map((p) => (
            <div key={p.identity} className="aspect-video min-h-0">
              <PersonTile participant={p} />
            </div>
          ))}
        </div>
      )}
      {!canPlayAudio && (
        <div className="absolute inset-x-0 bottom-6 flex justify-center">
          <Button variant="brand" size="xl" onClick={() => void startAudio()}>
            <Volume2 data-icon="inline-start" />
            {t.voice.enableAudio}
          </Button>
        </div>
      )}
    </div>
  );
}

function PersonTile({ participant, compact }: { participant: Participant; compact?: boolean }) {
  const t = useT();
  const speaking = useIsSpeaking(participant);
  const muted = useIsMuted({ participant, source: Track.Source.Microphone });
  const name = participant.name || participant.identity;
  return (
    <div
      className={cn(
        "relative flex h-full w-full items-center justify-center overflow-hidden rounded-xl bg-[#1a1a24] ring-2 transition-shadow",
        speaking ? "ring-signal" : "ring-transparent",
      )}
      data-testid="person-tile"
      data-identity={participant.identity}
      data-speaking={speaking}
    >
      <UserAvatar userId={participant.identity} name={name} avatar={metadataAvatar(participant)} size={compact ? "md" : "xl"} speaking={speaking} />
      <span className="absolute bottom-2 start-2 flex max-w-[80%] items-center gap-1.5 rounded-md bg-black/60 px-2 py-0.5 text-xs font-medium text-white">
        {muted && <MicOff className="size-3 text-tally" aria-label={t.voice.muted} />}
        <span className="truncate">{participant.isLocal ? `${name} (${t.common.you})` : name}</span>
      </span>
    </div>
  );
}

function ShareTile({ trackRef, large }: { trackRef: TrackReference; large?: boolean }) {
  const t = useT();
  const voice = useVoice();
  const tileRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const fullscreen = useFullscreen(tileRef);
  const muted = useIsMuted(trackRef);
  const stats = useVideoStats(large ? trackRef.publication?.track : undefined);
  const mine = trackRef.participant.isLocal;
  const name = trackRef.participant.name || trackRef.participant.identity;

  return (
    <div ref={tileRef} className="group/share relative h-full w-full overflow-hidden rounded-xl bg-black ring-1 ring-white/[0.06]" data-testid="share-tile" data-identity={trackRef.participant.identity}>
      <VideoTrack trackRef={trackRef} ref={videoRef} muted playsInline className="absolute inset-0 h-full w-full object-contain" data-testid="screen-video" />
      {muted && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/60">
          <Pause className="size-7 text-white/80" />
          <span className="text-sm text-white/80">{t.voice.paused}</span>
        </div>
      )}
      <div className="pointer-events-none absolute inset-x-2 top-2 flex items-start justify-between gap-2">
        <span className="flex items-center gap-1.5 rounded-md bg-black/60 px-2 py-1 text-xs text-white">
          <span className="rounded bg-tally px-1 text-[10px] font-bold uppercase">{t.voice.live}</span>
          <span className="truncate">{mine ? t.voice.yourScreen : format(t.voice.screenOf, { name })}</span>
        </span>
        {large && stats && stats.width > 0 && (
          <span
            className="rounded-md bg-black/60 px-2 py-1 font-mono text-[11px] text-white/85 tabular"
            data-testid="stream-stats"
            data-width={stats.width}
            data-height={stats.height}
            data-fps={stats.fps}
            data-bitrate={stats.bitrate}
          >
            {formatStats(stats)}
            {stats.limitation && <span className="ms-1.5 text-amber-300">({stats.limitation})</span>}
          </span>
        )}
      </div>
      {large && (
        <button
          type="button"
          onClick={() => void fullscreen.toggle()}
          aria-label={fullscreen.isFullscreen ? t.voice.exitFullscreen : t.voice.fullscreen}
          className="absolute bottom-2 end-2 rounded-lg bg-black/60 p-2 text-white opacity-0 transition-opacity group-hover/share:opacity-100 focus-visible:opacity-100"
        >
          {fullscreen.isFullscreen ? <Minimize className="size-4" /> : <Maximize className="size-4" />}
        </button>
      )}
      {large && mine && <FrozenHint videoRef={videoRef} enabled={voice.share.status === "live" && voice.share.capturedSurface !== "browser"} />}
    </div>
  );
}

function FrozenHint({ videoRef, enabled }: { videoRef: RefObject<HTMLVideoElement | null>; enabled: boolean }) {
  const t = useT();
  const voice = useVoice();
  const fps = useFrozenCapture(videoRef, enabled);
  if (fps === null) return null;
  return (
    <div role="status" data-testid="choppy-hint" className="absolute inset-x-3 bottom-3 me-12 flex flex-wrap items-center gap-3 rounded-xl border border-amber-400/30 bg-black/75 px-3 py-2 text-[13px] text-amber-100">
      <span className="min-w-0 flex-1">{format(t.voice.choppy, { fps })}</span>
      <Button size="sm" variant="secondary" onClick={() => void voice.share.switchSource("browser")}>
        {voice.share.desktop ? t.desktop.useTheater : t.controls.switchToTab}
      </Button>
    </div>
  );
}

function VoiceControls() {
  const t = useT();
  const voice = useVoice();
  const { share } = voice;
  const sharing = share.status === "live" || share.status === "paused";
  const micOff = voice.muted || voice.deafened;

  return (
    <div className="flex shrink-0 justify-center px-3 pb-4">
      <div
        role="toolbar"
        aria-label={t.voice.connected}
        className="flex items-center gap-2 rounded-full border border-white/[0.08] bg-charcoal/90 p-2 shadow-[0_20px_60px_-20px_rgb(0_0_0/0.9)] backdrop-blur"
      >
        <ControlButton label={micOff ? t.voice.unmute : t.voice.mute} tone={micOff ? "off" : "default"} onClick={voice.toggleMute} data-testid="mic-button" aria-pressed={!micOff}>
          {micOff ? <MicOff /> : <Mic />}
        </ControlButton>
        <ControlButton label={voice.deafened ? t.voice.undeafen : t.voice.deafen} tone={voice.deafened ? "off" : "default"} onClick={voice.toggleDeafen}>
          {voice.deafened ? <HeadphoneOff /> : <Headphones />}
        </ControlButton>
        <span className="mx-1 h-6 w-px bg-white/10" aria-hidden="true" />
        {sharing ? (
          <ControlButton label={t.voice.stopSharing} tone="off" onClick={() => void share.stop()} data-testid="stop-share-button">
            <MonitorX />
          </ControlButton>
        ) : (
          <ControlButton label={t.voice.shareScreen} tone="active" onClick={() => void share.start()} disabled={share.status === "starting"} data-testid="share-button">
            {share.status === "starting" ? <Loader2 className="animate-spin" /> : <MonitorUp />}
          </ControlButton>
        )}
        {sharing && (
          <ControlButton
            label={share.status === "paused" ? t.voice.resume : t.voice.pause}
            tone={share.status === "paused" ? "off" : "default"}
            onClick={() => void (share.status === "paused" ? share.resume() : share.pause())}
            data-testid="pause-button"
          >
            {share.status === "paused" ? <Play /> : <Pause />}
          </ControlButton>
        )}
        <QualityPopover share={share} />
        <AudioSettingsPopover />
        <span className="mx-1 h-6 w-px bg-white/10" aria-hidden="true" />
        <ControlButton label={t.voice.leave} tone="danger" onClick={() => void voice.leave()} data-testid="leave-voice">
          <PhoneOff />
        </ControlButton>
      </div>
    </div>
  );
}
