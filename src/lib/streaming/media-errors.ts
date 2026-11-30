import type { Dictionary } from "@/lib/i18n";

export type MediaErrorKind =
  | "permission-denied"
  | "not-found"
  | "in-use"
  | "unsupported"
  | "insecure"
  | "unknown";

/** Classify getUserMedia / getDisplayMedia failures (DOMException names). */
export function classifyMediaError(error: unknown): MediaErrorKind {
  const name = (error as { name?: string } | null)?.name ?? "";
  switch (name) {
    case "NotAllowedError":
    case "PermissionDeniedError":
    case "SecurityError":
      return "permission-denied";
    case "NotFoundError":
    case "DevicesNotFoundError":
    case "OverconstrainedError":
      return "not-found";
    case "NotReadableError":
    case "TrackStartError":
    case "AbortError":
      return "in-use";
    case "NotSupportedError":
    case "TypeError":
      return "unsupported";
    default:
      return "unknown";
  }
}

export function screenShareErrorMessage(kind: MediaErrorKind, t: Dictionary): string {
  switch (kind) {
    case "permission-denied":
      return t.media.screenPermissionDenied;
    case "unsupported":
      return t.media.unsupportedBrowser;
    case "insecure":
      return t.media.insecureContext;
    default:
      return t.media.publishFailed;
  }
}

export function microphoneErrorMessage(kind: MediaErrorKind, t: Dictionary): string {
  switch (kind) {
    case "permission-denied":
      return t.media.micPermissionDenied;
    case "not-found":
      return t.media.deviceNotFound;
    case "in-use":
      return t.media.deviceInUse;
    case "unsupported":
      return t.media.unsupportedBrowser;
    default:
      return t.media.connectionFailed;
  }
}
