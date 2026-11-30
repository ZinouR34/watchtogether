"use client";

import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { RoomContext } from "@livekit/components-react";
import { DisconnectReason, Room, RoomEvent, VideoPresets } from "livekit-client";
import { Loader2 } from "lucide-react";
import { ApiError, apiFetch } from "@/lib/api/client";
import { useT } from "@/lib/i18n/client";
import type { RoomDetailsDto, TokenResponseDto } from "@/types/api";
import { EndScreen, type EndKind } from "./end-screen";
import { RoomLayout } from "./room-layout";
import { RoomUiProvider } from "./room-ui-context";

type Phase =
  | { kind: "connecting" }
  | { kind: "connected" }
  | { kind: "error"; message: string; retryable: boolean }
  | { kind: "ended"; end: EndKind };

function createRoom() {
  return new Room({
    // Viewers: subscribe to the simulcast layer that matches the rendered size,
    // and pause video that is not visible.
    adaptiveStream: { pixelDensity: "screen" },
    // Host: stop encoding layers no viewer is consuming.
    dynacast: true,
    disconnectOnPageLeave: true,
    audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    publishDefaults: { dtx: true, red: true, videoCodec: "vp8", screenShareEncoding: VideoPresets.h1080.encoding },
  });
}

export function WatchRoom({
  initialRoom,
  me,
}: {
  initialRoom: RoomDetailsDto;
  me: { id: string; name: string; avatar: string };
}) {
  const t = useT();
  const router = useRouter();
  const [room] = useState(createRoom);
  const [connection, setConnection] = useState<TokenResponseDto | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "connecting" });
  const endReason = useRef<"closed" | "expired" | null>(null);
  const leaving = useRef(false);

  const [attempt, setAttempt] = useState(0);

  const onTokenError = useEffectEvent((error: unknown) => {
    if (error instanceof ApiError) {
      if (error.code === "ROOM_CLOSED") return setPhase({ kind: "ended", end: "closed" });
      if (error.code === "ROOM_EXPIRED") return setPhase({ kind: "ended", end: "expired" });
      if (error.code === "REMOVED_FROM_ROOM") return setPhase({ kind: "ended", end: "removed" });
      if (error.code === "UNAUTHORIZED") return router.replace(`/login?callbackUrl=/room/${initialRoom.id}`);
      setPhase({ kind: "error", message: error.message, retryable: error.code !== "NOT_FOUND" });
    } else {
      setPhase({ kind: "error", message: t.errors.INTERNAL, retryable: true });
    }
  });

  // Ask the server for a media token. Membership, capacity and permissions are checked there.
  useEffect(() => {
    let cancelled = false;
    apiFetch<TokenResponseDto>("/api/livekit/token", { method: "POST", body: { roomId: initialRoom.id } })
      .then((res) => {
        if (!cancelled) setConnection(res);
      })
      .catch((error) => {
        if (!cancelled) onTokenError(error);
      });
    return () => {
      cancelled = true;
    };
  }, [initialRoom.id, attempt]);

  /** Rejoin / retry button handler. */
  const requestToken = useCallback(() => {
    setPhase({ kind: "connecting" });
    setConnection(null);
    setAttempt((n) => n + 1);
  }, []);

  // Connect whenever a fresh token arrives; disconnect on unmount / token change.
  useEffect(() => {
    if (!connection) return;
    let cancelled = false;
    room
      .connect(connection.serverUrl, connection.token, { autoSubscribe: true })
      .then(() => {
        if (!cancelled) setPhase({ kind: "connected" });
      })
      .catch((error) => {
        if (cancelled) return;
        console.error("[room] connect failed", error);
        setPhase({ kind: "error", message: t.media.connectionFailed, retryable: true });
      });
    return () => {
      cancelled = true;
      void room.disconnect();
    };
  }, [connection, room, t]);

  useEffect(() => {
    const onDisconnected = (reason?: DisconnectReason) => {
      if (leaving.current || reason === DisconnectReason.CLIENT_INITIATED) return;
      switch (reason) {
        case DisconnectReason.PARTICIPANT_REMOVED:
          setPhase({ kind: "ended", end: "removed" });
          break;
        case DisconnectReason.ROOM_DELETED:
        case DisconnectReason.ROOM_CLOSED:
          setPhase({ kind: "ended", end: endReason.current ?? "closed" });
          break;
        case DisconnectReason.DUPLICATE_IDENTITY:
          setPhase({ kind: "ended", end: "duplicate" });
          break;
        default:
          setPhase({ kind: "ended", end: "disconnected" });
      }
    };
    room.on(RoomEvent.Disconnected, onDisconnected);
    return () => {
      room.off(RoomEvent.Disconnected, onDisconnected);
    };
  }, [room]);

  const leave = useCallback(async () => {
    leaving.current = true;
    await Promise.allSettled([
      apiFetch(`/api/rooms/${initialRoom.id}/leave`, { method: "POST" }),
      room.disconnect(),
    ]);
    router.push("/dashboard");
    router.refresh();
  }, [initialRoom.id, room, router]);

  const onRoomEnded = useCallback((reason: "closed" | "expired") => {
    endReason.current = reason;
  }, []);

  if (phase.kind === "ended") {
    return <EndScreen kind={phase.end} onRejoin={phase.end === "disconnected" || phase.end === "duplicate" ? requestToken : undefined} />;
  }

  if (phase.kind === "error") {
    return <EndScreen kind="error" message={phase.message} onRejoin={phase.retryable ? requestToken : undefined} />;
  }

  if (phase.kind === "connecting") {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4" role="status" aria-live="polite">
        <Loader2 className="size-7 animate-spin text-[#a99fff]" />
        <p className="text-sm text-muted-foreground">{t.room.connecting}</p>
      </div>
    );
  }

  return (
    <RoomContext.Provider value={room}>
      <RoomUiProvider room={room} initialRoom={initialRoom} me={me} onRoomEnded={onRoomEnded} onLeave={leave}>
        <RoomLayout />
      </RoomUiProvider>
    </RoomContext.Provider>
  );
}
