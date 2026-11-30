/** Shared, framework-agnostic constants (safe to import on client and server). */

export const APP_NAME = "WatchTogether";

/** Platform-wide maximum number of viewers per room (in addition to the host). */
export const MAX_VIEWERS = 10;

/** Max active (non-expired, non-closed) rooms a single user can host at once. */
export const MAX_ACTIVE_ROOMS_PER_HOST = 5;

export const ROOM_NAME_MAX_LENGTH = 80;
export const USER_NAME_MAX_LENGTH = 50;
export const CHAT_MESSAGE_MAX_LENGTH = 500;
export const CHAT_HISTORY_PAGE_SIZE = 50;

/** Allowed room lifetimes, in hours. */
export const ROOM_DURATION_OPTIONS = [1, 2, 4, 8, 12, 24] as const;
export type RoomDurationHours = (typeof ROOM_DURATION_OPTIONS)[number];
export const DEFAULT_ROOM_DURATION_HOURS: RoomDurationHours = 4;

/** Days to keep closed/expired rooms (and their chat history) before purging. */
export const ROOM_RETENTION_DAYS = 30;

/** LiveKit room names are namespaced so the SFU can be shared with other apps. */
export const LIVEKIT_ROOM_PREFIX = "wt_";

/** Data channel topics. Only the server publishes on these (clients lack canPublishData). */
export const DATA_TOPIC = {
  chat: "wt.chat",
  room: "wt.room",
} as const;

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;
