"use client";

import Link from "next/link";
import { useParticipants } from "@livekit/components-react";
import { UserPlus, Users } from "lucide-react";
import { LogoMark } from "@/components/layout/logo";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/client";
import { ConnectionQualityBadge } from "./connection-quality";
import { useRoomUi } from "./room-ui-context";

export function RoomHeader() {
  const t = useT();
  const { details, isHost, openSidebarTab, room } = useRoomUi();
  const participants = useParticipants();

  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-white/[0.06] px-3 sm:px-4">
      <div className="flex min-w-0 items-center gap-3">
        <Link href="/dashboard" aria-label={t.nav.dashboard} className="shrink-0 rounded-md">
          <LogoMark className="size-6" />
        </Link>
        <span className="h-5 w-px bg-white/10" aria-hidden="true" />
        <h1 className="truncate text-[15px] font-semibold" data-testid="room-name">
          {details.name}
        </h1>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={() => openSidebarTab("people")}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-[13px] text-muted-foreground transition-colors hover:bg-white/[0.05] hover:text-foreground"
          aria-label={`${participants.length} ${t.participants.online}`}
        >
          <Users className="size-4" />
          <span className="tabular" data-testid="participant-count">
            {participants.length}
          </span>
        </button>
        <ConnectionQualityBadge participant={room.localParticipant} label={t.room.yourConnection} />
        {isHost && (
          <Button variant="secondary" size="lg" className="px-3" onClick={() => openSidebarTab("info")}>
            <UserPlus data-icon="inline-start" />
            <span className="hidden sm:inline">{t.room.inviteTitle}</span>
          </Button>
        )}
      </div>
    </header>
  );
}
