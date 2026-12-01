"use client";

import { useEffect, useState } from "react";
import { useLocalParticipant } from "@livekit/components-react";
import { Loader2, LogOut, Maximize, MessageSquareText, Mic, MicOff, Minimize, MonitorUp, MonitorX, Pause, Play } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { AudioSettingsPopover } from "@/components/streaming/audio-settings-popover";
import { DesktopSharePicker } from "@/components/streaming/desktop-share-picker";
import { QualityPopover } from "@/components/streaming/quality-popover";
import { ApiError, apiFetch } from "@/lib/api/client";
import { useT } from "@/lib/i18n/client";
import { classifyMediaError, microphoneErrorMessage } from "@/lib/streaming/media-errors";
import { ControlButton } from "./control-button";
import { useRoomUi } from "./room-ui-context";

export function ControlBar() {
  const t = useT();
  const { isHost, share, sidebarOpen, setSidebarOpen, chat, fullscreen } = useRoomUi();
  const sharing = share.status === "live" || share.status === "paused";

  return (
    <div className="flex shrink-0 items-center justify-center px-3 pb-4 sm:pb-5">
      <div
        role="toolbar"
        aria-label="Room controls"
        className="flex max-w-full items-center gap-1.5 overflow-x-auto rounded-full border border-white/[0.08] bg-charcoal/90 p-1.5 sm:gap-2 sm:p-2 shadow-[0_20px_60px_-20px_rgb(0_0_0/0.9)] backdrop-blur"
      >
        {isHost && (
          <>
            {sharing ? (
              <ControlButton label={t.controls.stopSharing} tone="off" onClick={() => void share.stop()} data-testid="stop-share-button">
                <MonitorX />
              </ControlButton>
            ) : (
              <ControlButton
                label={t.controls.shareScreen}
                tone="active"
                onClick={() => void share.start()}
                disabled={share.status === "starting"}
                data-testid="share-button"
              >
                {share.status === "starting" ? <Loader2 className="animate-spin" /> : <MonitorUp />}
              </ControlButton>
            )}
            {sharing && (
              <ControlButton
                label={share.status === "paused" ? t.controls.resume : t.controls.pause}
                tone={share.status === "paused" ? "off" : "default"}
                onClick={() => void (share.status === "paused" ? share.resume() : share.pause())}
                data-testid="pause-button"
              >
                {share.status === "paused" ? <Play /> : <Pause />}
              </ControlButton>
            )}
            <QualityPopover share={share} />
            <DesktopSharePicker share={share} />
            <span className="mx-1 hidden h-6 w-px bg-white/10 sm:block" aria-hidden="true" />
          </>
        )}
        <MicButton />
        <AudioSettingsPopover />
        <span className="mx-1 hidden h-6 w-px bg-white/10 sm:block" aria-hidden="true" />
        <div className="relative">
          <ControlButton
            label={t.controls.toggleChat}
            tone={sidebarOpen ? "active" : "default"}
            aria-pressed={sidebarOpen}
            onClick={() => setSidebarOpen(!sidebarOpen)}
            data-testid="sidebar-toggle"
          >
            <MessageSquareText />
          </ControlButton>
          {chat.unread > 0 && (
            <span className="pointer-events-none absolute -right-0.5 -top-0.5 flex min-w-5 items-center justify-center rounded-full bg-tally px-1 text-[11px] font-semibold text-white tabular">
              {chat.unread > 9 ? "9+" : chat.unread}
            </span>
          )}
        </div>
        {fullscreen.supported && (
          <ControlButton
            label={fullscreen.isFullscreen ? t.room.exitFullscreen : t.room.fullscreen}
            onClick={() => void fullscreen.toggle()}
            className="hidden sm:inline-flex"
          >
            {fullscreen.isFullscreen ? <Minimize /> : <Maximize />}
          </ControlButton>
        )}
        <LeaveButton />
      </div>
    </div>
  );
}

function MicButton() {
  const t = useT();
  const { localParticipant, isMicrophoneEnabled } = useLocalParticipant();
  const { isHost, settings, me } = useRoomUi();
  const allowed = isHost || (settings.allowViewerMic && me.canSpeak);
  const [pending, setPending] = useState(false);

  // If the host revokes voice permission, make sure our mic is off locally too.
  useEffect(() => {
    if (!allowed && isMicrophoneEnabled) void localParticipant.setMicrophoneEnabled(false).catch(() => undefined);
  }, [allowed, isMicrophoneEnabled, localParticipant]);

  async function toggle() {
    setPending(true);
    try {
      await localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled);
    } catch (error) {
      toast.error(microphoneErrorMessage(classifyMediaError(error), t));
    } finally {
      setPending(false);
    }
  }

  const label = !allowed ? t.controls.micBlocked : isMicrophoneEnabled ? t.controls.micOn : t.controls.micOff;
  return (
    <ControlButton
      label={label}
      tone={!allowed || !isMicrophoneEnabled ? "off" : "default"}
      onClick={toggle}
      disabled={!allowed || pending}
      aria-pressed={isMicrophoneEnabled}
      data-testid="mic-button"
    >
      {isMicrophoneEnabled ? <Mic /> : <MicOff />}
    </ControlButton>
  );
}

function LeaveButton() {
  const t = useT();
  const { isHost, leave, details } = useRoomUi();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState<"leave" | "close" | null>(null);

  async function doLeave() {
    setPending("leave");
    await leave();
  }

  async function closeRoom() {
    setPending("close");
    try {
      await apiFetch(`/api/rooms/${details.id}`, { method: "DELETE" });
      // The server tears down the media room; the disconnect handler shows the end screen.
      setOpen(false);
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : t.errors.INTERNAL);
      setPending(null);
    }
  }

  if (!isHost) {
    return (
      <ControlButton label={t.room.leave} tone="danger" onClick={doLeave} disabled={!!pending} data-testid="leave-button">
        {pending ? <Loader2 className="animate-spin" /> : <LogOut />}
      </ControlButton>
    );
  }

  return (
    <>
      <ControlButton label={t.room.leave} tone="danger" onClick={() => setOpen(true)} data-testid="leave-button">
        <LogOut />
      </ControlButton>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle>{t.room.leaveConfirm}</DialogTitle>
            <DialogDescription>{t.room.leaveHostBody}</DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:justify-between">
            <Button variant="destructive" size="lg" className="px-3.5" onClick={closeRoom} disabled={!!pending} data-testid="close-room-button">
              {pending === "close" && <Loader2 className="animate-spin" data-icon="inline-start" />}
              {t.room.closeRoom}
            </Button>
            <Button variant="secondary" size="lg" className="px-3.5" onClick={doLeave} disabled={!!pending} data-testid="confirm-leave-button">
              {pending === "leave" && <Loader2 className="animate-spin" data-icon="inline-start" />}
              {t.room.leave}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
