"use client";

import { useEffect, useRef, type ComponentProps, type Ref } from "react";
import type { MediaRoom, RoomTrack } from "@/lib/media/client/room";

function setRefs<T>(element: T | null, ...refs: Array<Ref<T> | undefined>) {
  for (const ref of refs) {
    if (typeof ref === "function") ref(element);
    else if (ref) (ref as { current: T | null }).current = element;
  }
}

/**
 * Shows one screen share. A remote video is only received while this element is
 * mounted, at the simulcast layer that fits its size (MediaRoom.attachVideo); our
 * own share is shown straight from the capture, without encoding.
 */
export function MediaVideo({
  room,
  track,
  ref,
  ...props
}: { room: MediaRoom; track: RoomTrack; ref?: Ref<HTMLVideoElement> } & Omit<ComponentProps<"video">, "ref" | "src">) {
  const elementRef = useRef<HTMLVideoElement | null>(null);
  const media = track.track;

  useEffect(() => {
    const element = elementRef.current;
    if (!element) return;
    element.srcObject = media ? new MediaStream([media]) : null;
    if (media) element.play().catch(() => undefined); // muted video may always autoplay
    return () => {
      element.srcObject = null;
    };
  }, [media]);

  useEffect(() => {
    const element = elementRef.current;
    if (!element || track.isLocal) return;
    return room.attachVideo(track.id, element);
  }, [room, track.id, track.isLocal]);

  return <video ref={(el) => setRefs(el, elementRef, ref)} autoPlay muted playsInline {...props} />;
}

/**
 * Plays one remote audio track (someone's voice or their screen's sound).
 * `onBlocked` fires if the browser refuses to autoplay; bumping `unlock` (after a
 * click) tries again.
 */
export function RemoteAudio({
  track,
  volume,
  sinkId,
  unlock,
  onBlocked,
  ...props
}: {
  track: MediaStreamTrack;
  volume: number;
  sinkId: string;
  unlock: number;
  onBlocked: () => void;
} & Omit<ComponentProps<"audio">, "ref">) {
  const ref = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    element.srcObject = new MediaStream([track]);
    return () => {
      element.srcObject = null;
    };
  }, [track]);

  useEffect(() => {
    ref.current?.play().catch((error: unknown) => {
      if (error instanceof DOMException && error.name === "NotAllowedError") onBlocked();
    });
  }, [track, unlock, onBlocked]);

  useEffect(() => {
    if (ref.current) ref.current.volume = Math.min(1, Math.max(0, volume));
  }, [volume]);

  useEffect(() => {
    const element = ref.current as (HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }) | null;
    if (!element?.setSinkId) return;
    element.setSinkId(sinkId === "default" ? "" : sinkId).catch(() => undefined);
  }, [sinkId]);

  return <audio ref={ref} autoPlay {...props} />;
}
