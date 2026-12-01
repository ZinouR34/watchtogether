import { en } from "@/lib/i18n/dictionaries/en";

/** Stable, client-visible error codes. Messages live in the i18n dictionaries. */
export const ERROR_STATUS = {
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VALIDATION_ERROR: 400,
  BAD_ORIGIN: 403,
  RATE_LIMITED: 429,
  EMAIL_TAKEN: 409,
  USERNAME_TAKEN: 409,
  INVALID_CREDENTIALS: 401,
  INVALID_PASSWORD: 400,
  DUPLICATE_MESSAGE: 409,
  USER_NOT_FOUND: 404,
  CANNOT_FRIEND_SELF: 400,
  ALREADY_FRIENDS: 409,
  REQUEST_ALREADY_SENT: 409,
  NOT_FRIENDS: 403,
  FRIEND_LIMIT_REACHED: 409,
  ALREADY_MEMBER: 409,
  ALREADY_INVITED: 409,
  GROUP_LIMIT_REACHED: 409,
  GROUP_FULL: 409,
  CHANNEL_LIMIT_REACHED: 409,
  OWNER_ONLY: 403,
  OWNER_CANNOT_LEAVE: 409,
  LAST_TEXT_CHANNEL: 409,
  WRONG_CHANNEL_TYPE: 400,
  VOICE_CHANNEL_FULL: 409,
  MEDIA_UNAVAILABLE: 503,
  INTERNAL: 500,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS;

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details?: Record<string, unknown>;

  constructor(code: ErrorCode, options: { message?: string; details?: Record<string, unknown> } = {}) {
    super(options.message ?? en.errors[code]);
    this.name = "AppError";
    this.code = code;
    this.status = ERROR_STATUS[code];
    this.details = options.details;
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}

export type ApiErrorBody = {
  error: { code: ErrorCode; message: string; details?: Record<string, unknown> };
};
