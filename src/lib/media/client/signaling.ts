import { MEDIA_SIGNAL_PATH, type MediaEvent, type MediaMethod, type MediaRequests, type ServerMessage } from "../protocol";

/** A request the media server refused (`code` is its reason, e.g. "room_full"). */
export class MediaRequestError extends Error {
  readonly code: string;
  constructor(method: string, code: string) {
    super(`${method}: ${code}`);
    this.code = code;
  }
}

type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> };

const CONNECT_TIMEOUT_MS = 10_000;
const REQUEST_TIMEOUT_MS = 15_000;

/** The media server's signalling address for a configured base URL (ws://host:7880 → ws://host:7880/rtc). */
export function signalingUrl(serverUrl: string): string {
  return new URL(MEDIA_SIGNAL_PATH, serverUrl).toString();
}

/**
 * Request/response over one WebSocket: each request gets an id, the server answers
 * with the same id; anything without an id is an event (someone joined, a track
 * appeared…).
 */
export class Signaling {
  private readonly ws: WebSocket;
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private closed = false;
  onEvent: (event: MediaEvent) => void = () => undefined;
  onClose: (code: number) => void = () => undefined;

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener("message", (message) => this.onMessage(message.data));
    ws.addEventListener("close", (event) => this.finish(event.code));
  }

  static connect(url: string): Promise<Signaling> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error("media server did not answer"));
      }, CONNECT_TIMEOUT_MS);
      ws.addEventListener(
        "open",
        () => {
          clearTimeout(timer);
          resolve(new Signaling(ws));
        },
        { once: true },
      );
      ws.addEventListener(
        "error",
        () => {
          clearTimeout(timer);
          reject(new Error("could not reach the media server"));
        },
        { once: true },
      );
    });
  }

  get isOpen() {
    return !this.closed && this.ws.readyState === WebSocket.OPEN;
  }

  request<M extends MediaMethod>(method: M, params: MediaRequests[M]["params"]): Promise<MediaRequests[M]["result"]> {
    if (!this.isOpen) return Promise.reject(new MediaRequestError(method, "closed"));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new MediaRequestError(method, "timeout"));
      }, REQUEST_TIMEOUT_MS);
      this.pending.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject: (error) => reject(error instanceof MediaRequestError ? error : new MediaRequestError(method, error.message)),
        timer,
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  close() {
    if (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING) this.ws.close(1000);
    this.finish(1000, false);
  }

  private onMessage(data: unknown) {
    if (typeof data !== "string") return;
    let message: ServerMessage;
    try {
      message = JSON.parse(data) as ServerMessage;
    } catch {
      return;
    }
    if ("event" in message) {
      this.onEvent(message.event);
      return;
    }
    const pending = this.pending.get(message.id);
    if (!pending) return;
    this.pending.delete(message.id);
    clearTimeout(pending.timer);
    if (message.ok) pending.resolve(message.result);
    else pending.reject(new Error(message.error));
  }

  private finish(code: number, notify = true) {
    if (this.closed) return;
    this.closed = true;
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error("closed"));
    }
    this.pending.clear();
    if (notify) this.onClose(code);
  }
}
