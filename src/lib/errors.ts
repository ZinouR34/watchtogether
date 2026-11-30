import { en } from "@/lib/i18n/dictionaries/en";

/** Stable, client-visible error codes. Messages live in the i18n dictionaries. */
export const ERROR_STATUS = {
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VALIDATION_ERROR: 400,
  BAD_ORIGIN: 403,
  RATE_LIMITED: 429,
  ROOM_FULL: 409,
  ROOM_CLOSED: 410,
  ROOM_EXPIRED: 410,
  INVITE_INVALID: 404,
  REMOVED_FROM_ROOM: 403,
  EMAIL_TAKEN: 409,
  INVALID_CREDENTIALS: 401,
  INVALID_PASSWORD: 400,
  CHAT_DISABLED: 403,
  DUPLICATE_MESSAGE: 409,
  ROOM_LIMIT_REACHED: 409,
  HOST_ONLY: 403,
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
