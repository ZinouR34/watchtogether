"use client";

import { AudioTrack, useTracks, type TrackReference } from "@livekit/components-react";
import { Track } from "livekit-client";
import { useRoomUi } from "./room-ui-context";

const clamp = (v: number) => Math.min(1, Math.max(0, v));

/**
 * Plays every remote audio track: the host's stream audio and everyone's voice.
 * Stream ("movie") and voice volumes are independent, plus a per-person volume.
 * The local participant's own tracks are never played back (no echo).
 */
export function AudioRenderer() {
  const { audio } = useRoomUi();
  const refs = useTracks([Track.Source.Microphone, Track.Source.ScreenShareAudio], { onlySubscribed: true }).filter(
    (ref): ref is TrackReference => !ref.participant.isLocal && !!ref.publication,
  );

  return (
    <div hidden>
      {refs.map((ref) => {
        const isStream = ref.source === Track.Source.ScreenShareAudio;
        const volume = isStream
          ? audio.movieVolume
          : audio.voiceVolume * (audio.participantVolumes[ref.participant.identity] ?? 1);
        return <AudioTrack key={`${ref.participant.identity}:${ref.publication.trackSid}`} trackRef={ref} volume={clamp(volume)} />;
      })}
    </div>
  );
}
