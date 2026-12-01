"use client";

import { useRef, type RefObject } from "react";
import {
  useAudioPlayback,
  useIsMuted,
  useRemoteParticipants,
  useTracks,
  VideoTrack,
  type TrackReference,
} from "@livekit/components-react";
import { Track } from "livekit-client";
import { AppWindow, Loader2, Maximize, Minimize, MonitorUp, Pause, Volume2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/user-avatar";
import { AmbientGlow } from "@/components/streaming/ambient-glow";
import { useFrozenCapture } from "@/hooks/use-frozen-capture";
import { formatStats, useVideoStats } from "@/hooks/use-video-stats";
import { format, useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { useRoomUi } from "./room-ui-context";

export function Stage() {
  const t = useT();
  const { hostIdentity, isHost, details, stageRef, fullscreen, room, share } = useRoomUi();
  const videoRef = useRef<HTMLVideoElement>(null);
  const screenTracks = useTracks([{ source: Track.Source.ScreenShare, withPlaceholder: false }], {
    onlySubscribed: false,
  });
  const screen = screenTracks.find((ref) => ref.participant.identity === hostIdentity) as TrackReference | undefined;
  const remotes = useRemoteParticipants();
  const hostPresent = isHost || remotes.some((p) => p.identity === hostIdentity);
  const { canPlayAudio, startAudio } = useAudioPlayback(room);

  return (
    <div className="relative min-h-0 flex-1 p-3 sm:p-5">
      <div className="relative flex h-full w-full items-center justify-center [container-type:size]">
        <div
          ref={stageRef}
          className="group/stage relative aspect-video w-[min(100cqw,calc(100cqh*16/9))] bg-black"
          data-testid="stage"
          data-captured-surface={isHost ? (share.capturedSurface ?? "") : undefined}
        >
          <AmbientGlow videoRef={videoRef} active={!!screen} />
          <div
            className={cn(
              "@container absolute inset-0 overflow-hidden bg-black",
              fullscreen.isFullscreen ? "rounded-none" : "rounded-2xl border border-white/[0.07]",
            )}
          >
            {screen ? (
              <ScreenView trackRef={screen} videoRef={videoRef} hostName={details.host.name} isHost={isHost} />
            ) : (
              <EmptyStage hostPresent={hostPresent} />
            )}

            {!canPlayAudio && !isHost && (
              <div className="absolute inset-x-0 bottom-16 flex justify-center">
                <Button variant="brand" size="xl" onClick={() => void startAudio()}>
                  <Volume2 data-icon="inline-start" />
                  {t.room.enableAudio}
                </Button>
              </div>
            )}

            {fullscreen.supported && (
              <Button
                variant="secondary"
                size="icon-lg"
                onClick={() => void fullscreen.toggle()}
                aria-label={fullscreen.isFullscreen ? t.room.exitFullscreen : t.room.fullscreen}
                className="absolute bottom-3 right-3 bg-black/50 opacity-0 backdrop-blur transition-opacity group-hover/stage:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
              >
                {fullscreen.isFullscreen ? <Minimize /> : <Maximize />}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function ScreenView({
  trackRef,
  videoRef,
  hostName,
  isHost,
}: {
  trackRef: TrackReference;
  videoRef: RefObject<HTMLVideoElement | null>;
  hostName: string;
  isHost: boolean;
}) {
  const t = useT();
  const { share } = useRoomUi();
  const muted = useIsMuted(trackRef);
  const stats = useVideoStats(trackRef.publication?.track);
  // Tabs reliably capture video; windows/screens can freeze on hardware-overlay players.
  const watchForFreeze = isHost && !muted && share.status === "live" && share.capturedSurface !== "browser";
  const frozenFps = useFrozenCapture(videoRef, watchForFreeze);

  return (
    <>
      <VideoTrack
        trackRef={trackRef}
        ref={videoRef}
        muted
        playsInline
        className="absolute inset-0 h-full w-full object-contain"
        data-testid="screen-video"
      />
      {muted && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/60 backdrop-blur-sm">
          <Pause className="size-8 text-white/80" />
          <p className="text-sm text-white/80">{t.room.streamPaused}</p>
        </div>
      )}
      <div className="pointer-events-none absolute inset-x-3 top-3 flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 rounded-lg bg-black/55 px-2.5 py-1.5 text-xs text-white backdrop-blur">
          {muted ? (
            <span className="font-mono text-amber-300">PAUSED</span>
          ) : (
            <span className="flex items-center gap-1.5 font-mono" data-testid="live-badge">
              <span className="tally-dot size-1.5 rounded-full bg-tally" />
              LIVE
            </span>
          )}
          <span className="text-white/40">·</span>
          <span className="max-w-[40vw] truncate">{isHost ? t.room.youAreHost : hostName}</span>
        </div>
        {stats && stats.width > 0 && (
          <div
            className="rounded-lg bg-black/55 px-2.5 py-1.5 font-mono text-[11px] text-white/85 backdrop-blur tabular"
            data-testid="stream-stats"
            data-width={stats.width}
            data-height={stats.height}
            data-fps={stats.fps}
            data-bitrate={stats.bitrate}
          >
            {formatStats(stats)}
            {stats.limitation && <span className="ms-1.5 text-amber-300">({stats.limitation})</span>}
          </div>
        )}
      </div>
      {frozenFps !== null && (
        <div
          role="status"
          data-testid="choppy-hint"
          className="absolute inset-x-3 bottom-3 me-14 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-amber-400/30 bg-black/75 px-3 py-2.5 text-[13px] text-amber-100 backdrop-blur @lg:inset-x-4 @lg:bottom-4"
        >
          <span className="min-w-0 flex-1">
            {format(share.desktop ? t.room.choppyStreamDesktop : t.room.choppyStream, { fps: frozenFps })}
          </span>
          <Button size="sm" variant="secondary" onClick={() => void share.switchSource("browser")}>
            <AppWindow data-icon="inline-start" />
            {share.desktop ? t.desktop.useTheater : t.controls.switchToTab}
          </Button>
        </div>
      )}
      {isHost && share.switching && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/40">
          <Loader2 className="size-6 animate-spin text-white/80" />
        </div>
      )}
    </>
  );
}

function EmptyStage({ hostPresent }: { hostPresent: boolean }) {
  const t = useT();
  const { isHost, details, share } = useRoomUi();

  if (isHost) {
    return (
      <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center @lg:p-6">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(50%_60%_at_50%_45%,rgb(109_93_252/0.16),transparent)]" />
        <span className="relative hidden size-14 items-center justify-center rounded-2xl border border-violet/30 bg-violet/10 text-[#a99fff] @lg:inline-flex">
          <MonitorUp className="size-7" />
        </span>
        <h2 className="font-display relative text-base font-bold @lg:mt-5 @lg:text-xl @3xl:text-2xl">{t.room.startSharingPrompt}</h2>
        <p className="relative mt-2 hidden max-w-md text-sm text-muted-foreground @lg:block">
          {share.desktop ? t.room.startSharingBodyDesktop : t.room.startSharingBody}
        </p>
        {share.error && (
          <p role="alert" className="relative mt-3 max-w-md rounded-lg bg-tally/10 px-3 py-2 text-xs text-[#ff8f9a] @lg:mt-4 @lg:text-sm">
            {share.error}
          </p>
        )}
        <Button
          variant="brand"
          size="xl"
          className="relative mt-3 h-9 px-4 text-sm @lg:mt-6 @lg:h-11 @lg:px-5 @lg:text-[15px]"
          onClick={() => void share.start()}
          disabled={share.status === "starting"}
          data-testid="stage-share-button"
        >
          {share.status === "starting" ? <Loader2 className="animate-spin" data-icon="inline-start" /> : <MonitorUp data-icon="inline-start" />}
          {t.controls.shareScreen}
        </Button>
      </div>
    );
  }

  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center @lg:p-6" data-testid="stage-waiting">
      <UserAvatar
        userId={details.host.id}
        name={details.host.name}
        avatar={details.host.avatar}
        size="lg"
        className={cn("hidden @md:inline-flex", !hostPresent && "opacity-50 grayscale")}
      />
      <h2 className="text-sm font-semibold @md:mt-5 @md:text-lg">
        {hostPresent
          ? format(t.room.waitingForHost, { host: details.host.name })
          : format(t.room.hostAway, { host: details.host.name })}
      </h2>
      <p className="mt-1.5 hidden max-w-sm text-sm text-muted-foreground @md:block">
        {hostPresent ? t.room.waitingForHostBody : t.room.hostAwayBody}
      </p>
    </div>
  );
}
