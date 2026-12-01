"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AudioTrack, RoomContext, useTracks, type TrackReference } from "@livekit/components-react";
import { DisconnectReason, Room, RoomEvent, Track, VideoPresets } from "livekit-client";
import { toast } from "sonner";
import { useAppActions, useAppState } from "@/components/app/app-state";
import { DesktopSharePicker } from "@/components/streaming/desktop-share-picker";
import { useLocalStorageState } from "@/hooks/use-local-storage-state";
import { useScreenShare, type ScreenShareController } from "@/hooks/use-screen-share";
import { ApiError, apiFetch } from "@/lib/api/client";
import { useT } from "@/lib/i18n/client";
import { classifyMediaError, microphoneErrorMessage } from "@/lib/streaming/media-errors";
import type { VoiceTokenDto } from "@/types/api";

export type VoiceStatus = "idle" | "connecting" | "connected";

type AudioPrefs = {
  streamVolume: number;
  voiceVolume: number;
  participantVolumes: Record<string, number>;
  setStreamVolume: (v: number) => void;
  setVoiceVolume: (v: number) => void;
  setParticipantVolume: (identity: string, v: number) => void;
};

type VoiceValue = {
  room: Room;
  status: VoiceStatus;
  /** The voice channel we are in (or joining). */
  channelId: string | null;
  groupId: string | null;
  muted: boolean;
  deafened: boolean;
  join: (channelId: string) => Promise<void>;
  leave: () => Promise<void>;
  toggleMute: () => void;
  toggleDeafen: () => void;
  share: ScreenShareController;
  audio: AudioPrefs;
};

const VoiceContext = createContext<VoiceValue | null>(null);

export function useVoice(): VoiceValue {
  const value = useContext(VoiceContext);
  if (!value) throw new Error("useVoice must be used inside VoiceProvider");
  return value;
}

const isBool = (v: unknown): v is boolean => typeof v === "boolean";
const isVolume = (v: unknown): v is number => typeof v === "number" && v >= 0 && v <= 1;

function createRoom() {
  return new Room({
    // Subscribe to the simulcast layer that matches the rendered size; pause hidden video.
    adaptiveStream: { pixelDensity: "screen" },
    // Stop encoding layers nobody is watching.
    dynacast: true,
    disconnectOnPageLeave: true,
    audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    publishDefaults: { dtx: true, red: true, videoCodec: "vp8", screenShareEncoding: VideoPresets.h1080.encoding },
  });
}

function reportVoiceState(body: { channelId: string | null; muted?: boolean; deafened?: boolean; sharing?: boolean }) {
  return apiFetch("/api/voice/state", { method: "POST", body }).catch(() => undefined);
}

/**
 * One LiveKit connection for the whole app: you stay in a voice channel while
 * browsing other channels and groups, like a phone call in the background.
 */
export function VoiceProvider({ children }: { children: ReactNode }) {
  const t = useT();
  const { epoch } = useAppState();
  const { onGroupRemoved } = useAppActions();
  const [room] = useState(createRoom);
  const share = useScreenShare(room);
  const [status, setStatus] = useState<VoiceStatus>("idle");
  const [channel, setChannel] = useState<{ id: string; groupId: string | null } | null>(null);
  const [muted, setMuted] = useLocalStorageState("wt.voice.muted", false, isBool);
  const [deafened, setDeafened] = useLocalStorageState("wt.voice.deafened", false, isBool);
  const [streamVolume, setStreamVolume] = useLocalStorageState("wt.movieVolume", 1, isVolume);
  const [voiceVolume, setVoiceVolume] = useLocalStorageState("wt.voiceVolume", 1, isVolume);
  const [participantVolumes, setParticipantVolumes] = useState<Record<string, number>>({});
  const joinSeq = useRef(0);
  const leaving = useRef(false);
  const channelRef = useRef(channel);

  useEffect(() => {
    channelRef.current = channel;
  }, [channel]);

  const disconnectMedia = useCallback(async () => {
    leaving.current = true;
    try {
      await share.stop();
      await room.disconnect();
    } finally {
      leaving.current = false;
    }
  }, [room, share]);

  const leave = useCallback(async () => {
    joinSeq.current += 1;
    const wasIn = channelRef.current;
    setStatus("idle");
    setChannel(null);
    await disconnectMedia();
    if (wasIn) await reportVoiceState({ channelId: null });
  }, [disconnectMedia]);

  const join = useCallback(
    async (channelId: string) => {
      if (channelRef.current?.id === channelId) return;
      const seq = ++joinSeq.current;
      if (channelRef.current) await disconnectMedia();
      setChannel({ id: channelId, groupId: null });
      setStatus("connecting");
      try {
        const token = await apiFetch<VoiceTokenDto>("/api/voice/token", { method: "POST", body: { channelId } });
        if (seq !== joinSeq.current) return;
        setChannel({ id: channelId, groupId: token.groupId });
        await room.connect(token.serverUrl, token.token, { autoSubscribe: true });
        if (seq !== joinSeq.current) {
          await room.disconnect();
          return;
        }
        setStatus("connected");
      } catch (error) {
        if (seq !== joinSeq.current) return;
        console.error("[voice] join failed", error);
        setStatus("idle");
        setChannel(null);
        toast.error(error instanceof ApiError ? error.message : t.media.connectionFailed);
      }
    },
    [disconnectMedia, room, t],
  );

  // Microphone follows mute/deafen while connected.
  useEffect(() => {
    if (status !== "connected") return;
    const enable = !muted && !deafened;
    room.localParticipant.setMicrophoneEnabled(enable).catch((error) => {
      if (!enable) return;
      setMuted(true);
      toast.error(microphoneErrorMessage(classifyMediaError(error), t));
    });
  }, [deafened, muted, room, setMuted, status, t]);

  // Screen-share problems (permission denied, publish failed…) surface as a toast.
  const { error: shareError, clearError } = share;
  useEffect(() => {
    if (!shareError) return;
    toast.error(shareError);
    clearError();
  }, [clearError, shareError]);

  // Tell the group where we are; repeat after the live stream reconnects (epoch).
  const sharing = share.status === "live" || share.status === "paused";
  useEffect(() => {
    if (status !== "connected" || !channel) return;
    void reportVoiceState({ channelId: channel.id, muted: muted || deafened, deafened, sharing });
  }, [channel, deafened, epoch, muted, sharing, status]);

  // Dropped by the server / network: clean up and say so.
  useEffect(() => {
    const onDisconnected = (reason?: DisconnectReason) => {
      if (leaving.current || reason === DisconnectReason.CLIENT_INITIATED) return;
      const wasIn = channelRef.current;
      setStatus("idle");
      setChannel(null);
      if (wasIn) {
        void reportVoiceState({ channelId: null });
        toast(reason === DisconnectReason.DUPLICATE_IDENTITY ? t.voice.duplicate : t.voice.disconnected);
      }
    };
    room.on(RoomEvent.Disconnected, onDisconnected);
    return () => {
      room.off(RoomEvent.Disconnected, onDisconnected);
    };
  }, [room, t]);

  // Removed from (or deleted) the group we're talking in.
  useEffect(
    () =>
      onGroupRemoved((groupId) => {
        if (channelRef.current?.groupId === groupId) void leave();
      }),
    [leave, onGroupRemoved],
  );

  // Closing the app: leave the voice channel right away for everyone else.
  useEffect(() => {
    const onUnload = () => {
      if (!channelRef.current) return;
      navigator.sendBeacon("/api/voice/state", new Blob([JSON.stringify({ channelId: null })], { type: "application/json" }));
    };
    window.addEventListener("pagehide", onUnload);
    return () => window.removeEventListener("pagehide", onUnload);
  }, []);

  const value = useMemo<VoiceValue>(
    () => ({
      room,
      status,
      channelId: channel?.id ?? null,
      groupId: channel?.groupId ?? null,
      muted,
      deafened,
      join,
      leave,
      toggleMute: () => {
        if (deafened) {
          setDeafened(false);
          setMuted(false);
        } else setMuted(!muted);
      },
      toggleDeafen: () => setDeafened(!deafened),
      share,
      audio: {
        streamVolume,
        voiceVolume,
        participantVolumes,
        setStreamVolume,
        setVoiceVolume,
        setParticipantVolume: (identity, v) => setParticipantVolumes((prev) => ({ ...prev, [identity]: v })),
      },
    }),
    [
      room,
      status,
      channel,
      muted,
      deafened,
      join,
      leave,
      setDeafened,
      setMuted,
      share,
      streamVolume,
      voiceVolume,
      participantVolumes,
      setStreamVolume,
      setVoiceVolume,
    ],
  );

  return (
    <VoiceContext value={value}>
      <RoomContext.Provider value={room}>
        {children}
        {status === "connected" && <VoiceAudio />}
        <DesktopSharePicker share={share} />
      </RoomContext.Provider>
    </VoiceContext>
  );
}

const clamp = (v: number) => Math.min(1, Math.max(0, v));

/**
 * Plays everyone's voice and shared-screen sound (never our own — no echo).
 * Deafen silences everything; stream and voice volumes are independent.
 */
function VoiceAudio() {
  const { audio, deafened } = useVoice();
  const refs = useTracks([Track.Source.Microphone, Track.Source.ScreenShareAudio], { onlySubscribed: true }).filter(
    (ref): ref is TrackReference => !ref.participant.isLocal && !!ref.publication,
  );
  return (
    <div hidden>
      {refs.map((ref) => {
        const isStream = ref.source === Track.Source.ScreenShareAudio;
        const volume = deafened
          ? 0
          : isStream
            ? audio.streamVolume
            : audio.voiceVolume * (audio.participantVolumes[ref.participant.identity] ?? 1);
        return <AudioTrack key={`${ref.participant.identity}:${ref.publication.trackSid}`} trackRef={ref} volume={clamp(volume)} />;
      })}
    </div>
  );
}
