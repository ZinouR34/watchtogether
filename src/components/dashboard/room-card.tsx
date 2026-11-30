import Link from "next/link";
import { ArrowRight, Clock, Link2, Lock, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/user-avatar";
import { formatRelative } from "@/lib/format";
import { format, getDictionary } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { RoomListItemDto } from "@/types/api";

export function RoomCard({ room }: { room: RoomListItemDto }) {
  const t = getDictionary();
  const active = room.status === "ACTIVE";
  const someoneOnline = active && (room.onlineCount ?? 0) > 0;
  const statusLabel =
    room.status === "ACTIVE" ? t.dashboard.statusActive : room.status === "CLOSED" ? t.dashboard.statusClosed : t.dashboard.statusExpired;

  return (
    <li
      className={cn(
        "group relative flex flex-col rounded-2xl border border-white/[0.07] bg-charcoal p-5 transition-colors",
        active ? "hover:border-white/[0.14]" : "opacity-70",
      )}
      data-testid="room-card"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate font-semibold">{room.name}</h3>
          <div className="mt-1.5 flex items-center gap-2 text-xs text-muted-foreground">
            <UserAvatar userId={room.host.id} name={room.host.name} avatar={room.host.avatar} size="xs" />
            <span className="truncate">
              {room.role === "HOST" ? t.common.you : room.host.name} · {room.role === "HOST" ? t.common.host : t.common.viewer}
            </span>
          </div>
        </div>
        {someoneOnline ? (
          <Badge className="shrink-0 gap-1.5 border-tally/30 bg-tally/15 text-[#ff8f9a]">
            <span className="tally-dot size-1.5 rounded-full bg-tally" />
            {format(t.dashboard.watchingNow, { count: room.onlineCount ?? 0 })}
          </Badge>
        ) : (
          <Badge variant="outline" className="shrink-0 text-muted-foreground">
            {statusLabel}
          </Badge>
        )}
      </div>

      <dl className="mt-5 grid grid-cols-2 gap-y-2 text-[13px] text-muted-foreground">
        <div className="flex items-center gap-1.5">
          <dt className="sr-only">Access</dt>
          {room.isPrivate ? <Lock className="size-3.5" /> : <Link2 className="size-3.5" />}
          <dd>{room.isPrivate ? t.dashboard.privateRoom : t.dashboard.linkRoom}</dd>
        </div>
        <div className="flex items-center gap-1.5">
          <dt className="sr-only">Capacity</dt>
          <Users className="size-3.5" />
          <dd className="tabular">{format(t.dashboard.capacity, { max: room.maxParticipants })}</dd>
        </div>
        <div className="col-span-2 flex items-center gap-1.5">
          <dt className="sr-only">Lifetime</dt>
          <Clock className="size-3.5" />
          <dd>{active ? format(t.dashboard.expiresIn, { time: formatRelative(room.expiresAt) }) : t.dashboard.ended}</dd>
        </div>
      </dl>

      {active && (
        <Button asChild variant="secondary" size="lg" className="mt-5 w-full justify-between px-3.5">
          <Link href={`/room/${room.id}`}>
            {t.dashboard.enterRoom}
            <ArrowRight data-icon="inline-end" className="transition-transform group-hover:translate-x-0.5" />
          </Link>
        </Button>
      )}
    </li>
  );
}
