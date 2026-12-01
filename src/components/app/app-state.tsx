"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useMemo,
  useReducer,
  useRef,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ApiError, apiFetch } from "@/lib/api/client";
import { format, useT } from "@/lib/i18n/client";
import type {
  AppBootstrapDto,
  AppEventDto,
  FriendsStateDto,
  GroupDetailsDto,
  GroupInviteDto,
  GroupSummaryDto,
  MessageDto,
  MessagePageDto,
  VoiceChannelStateDto,
} from "@/types/api";

/**
 * Client-side app state: started from the server-rendered bootstrap, then kept
 * live by the Server-Sent-Events stream (/api/events). Low-traffic changes
 * ("friends changed") trigger a refetch; messages, presence and voice state
 * arrive with their payload.
 */

type ChannelMessages = { items: MessageDto[]; hasMore: boolean; loaded: boolean };

type State = Omit<AppBootstrapDto, "online" | "voice"> & {
  online: Set<string>;
  voice: Record<string, VoiceChannelStateDto>;
  details: Record<string, GroupDetailsDto>;
  messages: Record<string, ChannelMessages>;
  unread: Record<string, number>;
  activeChannelId: string | null;
  /** Increments every time the live stream (re)connects; consumers re-sync on change. */
  epoch: number;
  live: boolean;
};

type Action =
  | { type: "bootstrap"; data: AppBootstrapDto }
  | { type: "friends"; data: FriendsStateDto }
  | { type: "groups"; groups: GroupSummaryDto[] }
  | { type: "invites"; invites: GroupInviteDto[] }
  | { type: "details"; group: GroupDetailsDto }
  | { type: "group.removed"; groupId: string }
  | { type: "presence"; userId: string; online: boolean }
  | { type: "voice"; state: VoiceChannelStateDto }
  | { type: "message"; message: MessageDto; mine: boolean }
  | { type: "messages.page"; channelId: string; page: MessagePageDto; older: boolean }
  | { type: "active"; channelId: string | null }
  | { type: "live"; live: boolean; reconnected: boolean };

function mergeMessages(existing: MessageDto[], incoming: MessageDto[]): MessageDto[] {
  const byId = new Map(existing.map((m) => [m.id, m]));
  for (const m of incoming) byId.set(m.id, m);
  return [...byId.values()].sort((a, b) =>
    a.createdAt === b.createdAt ? a.id.localeCompare(b.id) : a.createdAt.localeCompare(b.createdAt),
  );
}

function voiceMap(states: VoiceChannelStateDto[]): Record<string, VoiceChannelStateDto> {
  return Object.fromEntries(states.filter((s) => s.members.length > 0).map((s) => [s.channelId, s]));
}

function init(data: AppBootstrapDto): State {
  return {
    ...data,
    online: new Set(data.online),
    voice: voiceMap(data.voice),
    details: {},
    messages: {},
    unread: {},
    activeChannelId: null,
    epoch: 0,
    live: false,
  };
}

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "bootstrap": {
      const groupIds = new Set(action.data.groups.map((g) => g.id));
      return {
        ...state,
        ...action.data,
        online: new Set(action.data.online),
        voice: voiceMap(action.data.voice),
        details: Object.fromEntries(Object.entries(state.details).filter(([id]) => groupIds.has(id))),
      };
    }
    case "friends": {
      const online = new Set(state.online);
      for (const f of action.data.friends) {
        if (action.data.online.includes(f.user.id)) online.add(f.user.id);
      }
      return { ...state, friends: action.data.friends, requests: action.data.requests, online };
    }
    case "groups":
      return { ...state, groups: action.groups };
    case "invites":
      return { ...state, invites: action.invites };
    case "details": {
      const online = new Set(state.online);
      for (const id of action.group.online) online.add(id);
      return { ...state, details: { ...state.details, [action.group.id]: action.group }, online };
    }
    case "group.removed": {
      const details = { ...state.details };
      delete details[action.groupId];
      const voice = Object.fromEntries(Object.entries(state.voice).filter(([, v]) => v.groupId !== action.groupId));
      return { ...state, groups: state.groups.filter((g) => g.id !== action.groupId), details, voice };
    }
    case "presence": {
      const online = new Set(state.online);
      if (action.online) online.add(action.userId);
      else online.delete(action.userId);
      return { ...state, online };
    }
    case "voice": {
      const voice = { ...state.voice };
      if (action.state.members.length === 0) delete voice[action.state.channelId];
      else voice[action.state.channelId] = action.state;
      return { ...state, voice };
    }
    case "message": {
      const { message } = action;
      const current = state.messages[message.channelId];
      const messages = current
        ? { ...state.messages, [message.channelId]: { ...current, items: mergeMessages(current.items, [message]) } }
        : state.messages;
      const unread =
        action.mine || state.activeChannelId === message.channelId
          ? state.unread
          : { ...state.unread, [message.channelId]: (state.unread[message.channelId] ?? 0) + 1 };
      return { ...state, messages, unread };
    }
    case "messages.page": {
      const current = state.messages[action.channelId];
      const items = mergeMessages(current?.items ?? [], action.page.messages);
      const hasMore = action.older || !current?.loaded ? action.page.hasMore : current.hasMore;
      return { ...state, messages: { ...state.messages, [action.channelId]: { items, hasMore, loaded: true } } };
    }
    case "active": {
      if (!action.channelId) return { ...state, activeChannelId: null };
      const unread = { ...state.unread };
      delete unread[action.channelId];
      return { ...state, activeChannelId: action.channelId, unread };
    }
    case "live":
      return { ...state, live: action.live, epoch: action.reconnected ? state.epoch + 1 : state.epoch };
  }
}

type AppActions = {
  refreshFriends: () => Promise<void>;
  refreshGroups: () => Promise<void>;
  refreshInvites: () => Promise<void>;
  loadGroupDetails: (groupId: string) => Promise<void>;
  loadMessages: (channelId: string, older?: boolean) => Promise<void>;
  sendMessage: (channelId: string, content: string) => Promise<void>;
  setActiveChannel: (channelId: string | null) => void;
  /** Subscribe to "group removed" (deleted / left / kicked). */
  onGroupRemoved: (listener: (groupId: string, reason: string) => void) => () => void;
};

const StateContext = createContext<State | null>(null);
const ActionsContext = createContext<AppActions | null>(null);

export function useAppState(): State {
  const value = useContext(StateContext);
  if (!value) throw new Error("useAppState must be used inside AppProvider");
  return value;
}

export function useAppActions(): AppActions {
  const value = useContext(ActionsContext);
  if (!value) throw new Error("useAppActions must be used inside AppProvider");
  return value;
}

export function AppProvider({ initial, children }: { initial: AppBootstrapDto; children: ReactNode }) {
  const t = useT();
  const router = useRouter();
  const [state, dispatch] = useReducer(reducer, initial, init);
  const stateRef = useRef(state);
  const removedListeners = useRef(new Set<(groupId: string, reason: string) => void>());

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  // The server layout re-renders after router.refresh() (e.g. profile saved): adopt its data.
  const firstInitial = useRef(initial);
  useEffect(() => {
    if (initial !== firstInitial.current) dispatch({ type: "bootstrap", data: initial });
  }, [initial]);

  const refreshFriends = useCallback(async () => {
    const previous = stateRef.current.requests.filter((r) => r.direction === "incoming").map((r) => r.id);
    const data = await apiFetch<FriendsStateDto>("/api/friends");
    dispatch({ type: "friends", data });
    for (const r of data.requests) {
      if (r.direction === "incoming" && !previous.includes(r.id)) toast(format(t.friends.newRequestToast, { name: r.user.name }));
    }
  }, [t]);

  const refreshGroups = useCallback(async () => {
    const { groups } = await apiFetch<{ groups: GroupSummaryDto[] }>("/api/groups");
    dispatch({ type: "groups", groups });
  }, []);

  const refreshInvites = useCallback(async () => {
    const previous = stateRef.current.invites.map((i) => i.id);
    const { invites } = await apiFetch<{ invites: GroupInviteDto[] }>("/api/invites");
    dispatch({ type: "invites", invites });
    for (const i of invites) {
      if (!previous.includes(i.id)) toast(format(t.invites.newInviteToast, { name: i.inviter.name, group: i.group.name }));
    }
  }, [t]);

  const loadGroupDetails = useCallback(async (groupId: string) => {
    try {
      const { group } = await apiFetch<{ group: GroupDetailsDto }>(`/api/groups/${groupId}`);
      dispatch({ type: "details", group });
    } catch (error) {
      if (error instanceof ApiError && error.code === "NOT_FOUND") dispatch({ type: "group.removed", groupId });
    }
  }, []);

  const loadMessages = useCallback(async (channelId: string, older = false) => {
    const current = stateRef.current.messages[channelId];
    const before = older ? current?.items[0]?.id : undefined;
    const page = await apiFetch<MessagePageDto>(
      `/api/channels/${channelId}/messages${before ? `?before=${encodeURIComponent(before)}` : ""}`,
    );
    dispatch({ type: "messages.page", channelId, page, older });
  }, []);

  const sendMessage = useCallback(async (channelId: string, content: string) => {
    const { message } = await apiFetch<{ message: MessageDto }>(`/api/channels/${channelId}/messages`, {
      method: "POST",
      body: { content },
    });
    dispatch({ type: "message", message, mine: true });
  }, []);

  const setActiveChannel = useCallback((channelId: string | null) => dispatch({ type: "active", channelId }), []);

  const onGroupRemoved = useCallback((listener: (groupId: string, reason: string) => void) => {
    removedListeners.current.add(listener);
    return () => {
      removedListeners.current.delete(listener);
    };
  }, []);

  const resync = useCallback(async () => {
    const data = await apiFetch<AppBootstrapDto>("/api/app");
    dispatch({ type: "bootstrap", data });
    const active = stateRef.current.activeChannelId;
    if (active && stateRef.current.messages[active]) await loadMessages(active).catch(() => undefined);
  }, [loadMessages]);

  const handleEvent = useEffectEvent((event: AppEventDto) => {
    const fail = (error: unknown) => console.warn("[app] refresh failed", error);
    switch (event.type) {
      case "friends.changed":
        void refreshFriends().catch(fail);
        break;
      case "presence":
        dispatch({ type: "presence", userId: event.userId, online: event.online });
        break;
      case "groups.changed":
        void refreshGroups().catch(fail);
        for (const id of Object.keys(stateRef.current.details)) void loadGroupDetails(id);
        break;
      case "group.members.changed":
        if (stateRef.current.details[event.groupId]) void loadGroupDetails(event.groupId);
        break;
      case "group.removed": {
        const group = stateRef.current.groups.find((g) => g.id === event.groupId);
        dispatch({ type: "group.removed", groupId: event.groupId });
        for (const listener of removedListeners.current) listener(event.groupId, event.reason);
        if (group && event.reason !== "left") {
          toast(format(event.reason === "kicked" ? t.groups.removedToast : t.groups.deletedToast, { group: group.name }));
        }
        break;
      }
      case "invites.changed":
        void refreshInvites().catch(fail);
        break;
      case "message.created":
        dispatch({ type: "message", message: event.message, mine: event.message.sender.id === stateRef.current.me.id });
        break;
      case "voice.state":
        dispatch({ type: "voice", state: event.state });
        break;
      case "hello":
        break;
    }
  });

  // The live stream. EventSource reconnects on network errors by itself; a
  // reconnect means events may have been missed, so the state is re-fetched.
  useEffect(() => {
    let source: EventSource | null = null;
    let disposed = false;
    let connectedOnce = false;
    let retry: ReturnType<typeof setTimeout> | undefined;

    const open = () => {
      source = new EventSource("/api/events");
      source.onmessage = (message) => {
        let event: AppEventDto;
        try {
          event = JSON.parse(message.data) as AppEventDto;
        } catch {
          return;
        }
        if (event.type === "hello") {
          const reconnected = connectedOnce;
          connectedOnce = true;
          dispatch({ type: "live", live: true, reconnected });
          if (reconnected) void resync().catch(() => undefined);
          return;
        }
        handleEvent(event);
      };
      source.onerror = () => {
        dispatch({ type: "live", live: false, reconnected: false });
        if (source?.readyState !== EventSource.CLOSED || disposed) return;
        // The server refused the stream (e.g. signed out) — find out why, then retry.
        retry = setTimeout(async () => {
          try {
            await apiFetch("/api/app");
            if (!disposed) open();
          } catch (error) {
            if (error instanceof ApiError && error.status === 401) router.replace("/login?callbackUrl=/app");
            else if (!disposed) open();
          }
        }, 3000);
      };
    };
    open();
    return () => {
      disposed = true;
      clearTimeout(retry);
      source?.close();
    };
  }, [resync, router]);

  const actions = useMemo<AppActions>(
    () => ({
      refreshFriends,
      refreshGroups,
      refreshInvites,
      loadGroupDetails,
      loadMessages,
      sendMessage,
      setActiveChannel,
      onGroupRemoved,
    }),
    [refreshFriends, refreshGroups, refreshInvites, loadGroupDetails, loadMessages, sendMessage, setActiveChannel, onGroupRemoved],
  );

  return (
    <ActionsContext value={actions}>
      <StateContext value={state}>{children}</StateContext>
    </ActionsContext>
  );
}
