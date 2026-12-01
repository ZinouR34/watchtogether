/** Shared, framework-agnostic constants (safe to import on client and server). */

export const APP_NAME = "WatchTogether";

export const USER_NAME_MAX_LENGTH = 50;
export const USERNAME_MIN_LENGTH = 2;
export const USERNAME_MAX_LENGTH = 32;

export const GROUP_NAME_MAX_LENGTH = 50;
export const CHANNEL_NAME_MAX_LENGTH = 32;

export const MESSAGE_MAX_LENGTH = 2000;
export const MESSAGE_PAGE_SIZE = 50;

/** Groups a user can belong to (owned + joined). */
export const MAX_GROUPS_PER_USER = 100;
export const MAX_GROUP_MEMBERS = 100;
export const MAX_CHANNELS_PER_GROUP = 50;
export const MAX_FRIENDS = 500;
/** People connected to one voice channel at once (LiveKit room capacity). */
export const VOICE_CHANNEL_CAPACITY = 25;

/** LiveKit room names are namespaced so the SFU can be shared with other apps. */
export const LIVEKIT_ROOM_PREFIX = "wt_vc_";

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

/** Default channels of a new group. */
export const DEFAULT_TEXT_CHANNEL = "general";
export const DEFAULT_VOICE_CHANNEL = "General";
