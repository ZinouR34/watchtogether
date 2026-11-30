"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState, type RefObject } from "react";
import type { Room } from "livekit-client";
import { useChat, type ChatState } from "@/hooks/use-chat";
import { useFullscreen } from "@/hooks/use-fullscreen";
import { useLocalStorageState } from "@/hooks/use-local-storage-state";
import { useMembers } from "@/hooks/use-members";
import { useScreenShare, type ScreenShareController } from "@/hooks/use-screen-share";
import { useServerEvents } from "@/hooks/use-server-events";
import type { ParticipantDto, RoomDetailsDto, RoomSettingsDto } from "@/types/api";

export type SidebarTab = "chat" | "people" | "info";

type Me = { id: string; name: string; avatar: string; role: "HOST" | "VIEWER"; canSpeak: boolean };

type AudioPrefs = {
  movieVolume: number;
  voiceVolume: number;
  participantVolumes: Record<string, number>;
  setMovieVolume: (v: number) => void;
  setVoiceVolume: (v: number) => void;
  setParticipantVolume: (identity: string, v: number) => void;
};

type RoomUiValue = {
  room: Room;
  details: RoomDetailsDto;
  settings: RoomSettingsDto;
  setSettings: (s: RoomSettingsDto) => void;
  setInviteUrl: (url: string) => void;
  me: Me;
  isHost: boolean;
  hostIdentity: string;
  share: ScreenShareController;
  chat: ChatState;
  members: ParticipantDto[];
  refreshMembers: () => void;
  audio: AudioPrefs;
  sidebarOpen: boolean;
  setSidebarOpen: (open: boolean) => void;
  sidebarTab: SidebarTab;
  setSidebarTab: (tab: SidebarTab) => void;
  openSidebarTab: (tab: SidebarTab) => void;
  stageRef: RefObject<HTMLDivElement | null>;
  fullscreen: ReturnType<typeof useFullscreen>;
  leave: () => Promise<void>;
};

const RoomUiContext = createContext<RoomUiValue | null>(null);

export function useRoomUi(): RoomUiValue {
  const value = useContext(RoomUiContext);
  if (!value) throw new Error("useRoomUi must be used inside RoomUiProvider");
  return value;
}

const isVolume = (v: unknown): v is number => typeof v === "number" && v >= 0 && v <= 1;

export function RoomUiProvider({
  room,
  initialRoom,
  me: initialMe,
  onRoomEnded,
  onLeave,
  children,
}: {
  room: Room;
  initialRoom: RoomDetailsDto;
  me: { id: string; name: string; avatar: string };
  onRoomEnded: (reason: "closed" | "expired") => void;
  onLeave: () => Promise<void>;
  children: React.ReactNode;
}) {
  const [details, setDetails] = useState(initialRoom);
  const [canSpeak, setCanSpeak] = useState(initialRoom.me.canSpeak);
  // Docked open on desktop, closed (drawer) on small screens. This tree only renders
  // on the client (after the media connection), so reading matchMedia here is safe.
  const [sidebarOpen, setSidebarOpenState] = useState(() => window.matchMedia("(min-width: 1024px)").matches);
  const [sidebarTab, setSidebarTabState] = useState<SidebarTab>("chat");
  const [movieVolume, setMovieVolume] = useLocalStorageState("wt.movieVolume", 1, isVolume);
  const [voiceVolume, setVoiceVolume] = useLocalStorageState("wt.voiceVolume", 1, isVolume);
  const [participantVolumes, setParticipantVolumes] = useState<Record<string, number>>({});
  const stageRef = useRef<HTMLDivElement>(null);
  const fullscreen = useFullscreen(stageRef);

  const isHost = initialRoom.me.role === "HOST";
  const share = useScreenShare(room);
  const chat = useChat(initialRoom.id, initialMe.id, sidebarOpen && sidebarTab === "chat");
  const { members, refresh: refreshMembers } = useMembers(initialRoom.id, room);

  useServerEvents(room, {
    onChatEvent: (event) => {
      if (event.type === "chat.message") chat.receive(event.message);
    },
    onRoomEvent: (event) => {
      switch (event.type) {
        case "room.updated":
          setDetails((d) => ({ ...d, ...event.room }));
          break;
        case "room.ended":
          onRoomEnded(event.reason);
          break;
        case "participant.updated":
          if (event.userId === initialMe.id) setCanSpeak(event.canSpeak);
          refreshMembers();
          break;
        case "participant.removed":
        case "participants.changed":
          refreshMembers();
          break;
      }
    },
  });

  const { markRead } = chat;
  const setSidebarOpen = useCallback(
    (open: boolean) => {
      setSidebarOpenState(open);
      if (open && sidebarTab === "chat") markRead();
    },
    [markRead, sidebarTab],
  );
  const setSidebarTab = useCallback(
    (tab: SidebarTab) => {
      setSidebarTabState(tab);
      if (tab === "chat") markRead();
    },
    [markRead],
  );
  const openSidebarTab = useCallback(
    (tab: SidebarTab) => {
      setSidebarTabState(tab);
      setSidebarOpenState(true);
      if (tab === "chat") markRead();
    },
    [markRead],
  );

  const value = useMemo<RoomUiValue>(
    () => ({
      room,
      details,
      settings: details,
      setSettings: (s) => setDetails((d) => ({ ...d, ...s })),
      setInviteUrl: (url) => setDetails((d) => ({ ...d, inviteUrl: url })),
      me: { ...initialMe, role: initialRoom.me.role, canSpeak },
      isHost,
      hostIdentity: initialRoom.host.id,
      share,
      chat,
      members,
      refreshMembers,
      audio: {
        movieVolume,
        voiceVolume,
        participantVolumes,
        setMovieVolume,
        setVoiceVolume,
        setParticipantVolume: (identity, v) => setParticipantVolumes((prev) => ({ ...prev, [identity]: v })),
      },
      sidebarOpen,
      setSidebarOpen,
      sidebarTab,
      setSidebarTab,
      openSidebarTab,
      stageRef,
      fullscreen,
      leave: onLeave,
    }),
    [
      room,
      details,
      initialMe,
      initialRoom,
      canSpeak,
      isHost,
      share,
      chat,
      members,
      refreshMembers,
      movieVolume,
      voiceVolume,
      participantVolumes,
      setMovieVolume,
      setVoiceVolume,
      sidebarOpen,
      setSidebarOpen,
      sidebarTab,
      setSidebarTab,
      openSidebarTab,
      fullscreen,
      onLeave,
    ],
  );

  return <RoomUiContext value={value}>{children}</RoomUiContext>;
}
