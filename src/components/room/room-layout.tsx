"use client";

import { useConnectionState } from "@livekit/components-react";
import { ConnectionState } from "livekit-client";
import { Loader2 } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useT } from "@/lib/i18n/client";
import { AudioRenderer } from "./audio-renderer";
import { ControlBar } from "./control-bar";
import { RoomHeader } from "./room-header";
import { useRoomUi } from "./room-ui-context";
import { Sidebar } from "./sidebar";
import { Stage } from "./stage";

export function RoomLayout() {
  const t = useT();
  const { sidebarOpen, setSidebarOpen, details } = useRoomUi();
  const connectionState = useConnectionState();
  const isDesktop = useMediaQuery("(min-width: 1024px)");

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-ink" data-testid="watch-room">
      <RoomHeader />
      {connectionState === ConnectionState.Reconnecting && (
        <div
          role="status"
          className="flex items-center justify-center gap-2 bg-amber-500/15 px-4 py-1.5 text-[13px] text-amber-200"
        >
          <Loader2 className="size-3.5 animate-spin" />
          {t.room.reconnecting}
        </div>
      )}
      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          <Stage />
          <ControlBar />
        </div>
        {isDesktop && sidebarOpen && (
          <aside className="flex w-[360px] shrink-0 border-l border-white/[0.06] bg-charcoal/60" aria-label={details.name}>
            <Sidebar />
          </aside>
        )}
      </div>
      {!isDesktop && (
        <Sheet open={sidebarOpen} onOpenChange={setSidebarOpen}>
          <SheetContent side="right" className="w-full max-w-[400px] gap-0 border-white/[0.08] bg-charcoal p-0">
            <SheetTitle className="sr-only">{details.name}</SheetTitle>
            <SheetDescription className="sr-only">{t.room.tabsChat}</SheetDescription>
            <Sidebar inDrawer />
          </SheetContent>
        </Sheet>
      )}
      <AudioRenderer />
    </div>
  );
}
