import { getCurrentUser } from "@/lib/auth/session";
import { hub } from "@/lib/realtime/hub";
import { registerRealtimeHandlers } from "@/lib/services/voice";
import type { AppEventDto } from "@/types/api";

registerRealtimeHandlers();

const KEEPALIVE_MS = 25_000;

/**
 * The app's live update stream (Server-Sent Events): new messages, friend
 * requests, invites, presence and voice-channel changes. One per open app; the
 * browser's EventSource reconnects by itself, and the app re-syncs on reconnect.
 */
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });

  const encoder = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const write = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          cleanup();
        }
      };
      const send = (event: AppEventDto) => write("data: " + JSON.stringify(event) + "\n\n");
      const connection = hub.connect(user.id, send, () => {
        cleanup();
        try {
          controller.close();
        } catch {
          // already closed
        }
      });
      const keepalive = setInterval(() => write(": keepalive\n\n"), KEEPALIVE_MS);
      cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(keepalive);
        hub.disconnect(connection);
      };
      request.signal.addEventListener("abort", () => cleanup());
      write("retry: 3000\n\n");
      send({ type: "hello" });
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
