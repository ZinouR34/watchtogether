import type { Metadata } from "next";
import { Clapperboard } from "lucide-react";
import { DashboardActions, EmptyCreateButton } from "@/components/dashboard/dashboard-actions";
import { RoomCard } from "@/components/dashboard/room-card";
import { requireUser } from "@/lib/auth/session";
import { format, getDictionary } from "@/lib/i18n";
import { listRoomsForUser } from "@/lib/services/rooms";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ create?: string; join?: string }>;
}) {
  const t = getDictionary();
  const user = await requireUser("/dashboard");
  const params = await searchParams;
  const rooms = await listRoomsForUser(user.id);
  const hosted = rooms.filter((r) => r.role === "HOST");
  const joined = rooms.filter((r) => r.role === "VIEWER");
  const initial = params.create ? "create" : params.join ? "join" : null;

  return (
    <div className="flex flex-col gap-12">
      <section className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-3xl font-bold sm:text-4xl">
            {format(t.dashboard.greeting, { name: user.name.split(" ")[0] })}
          </h1>
          <p className="mt-2 text-muted-foreground">{t.dashboard.subtitle}</p>
        </div>
        <DashboardActions initial={initial} />
      </section>

      <section aria-labelledby="hosted-heading">
        <h2 id="hosted-heading" className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          {t.dashboard.hostedRooms}
        </h2>
        {hosted.length === 0 ? (
          <div className="mt-4 flex flex-col items-center rounded-2xl border border-dashed border-white/[0.1] px-6 py-14 text-center">
            <span className="inline-flex size-12 items-center justify-center rounded-2xl bg-violet/10 text-[#a99fff]">
              <Clapperboard className="size-6" />
            </span>
            <h3 className="mt-4 font-semibold">{t.dashboard.noRooms}</h3>
            <p className="mt-1 max-w-sm text-sm text-muted-foreground">{t.dashboard.noRoomsBody}</p>
            <EmptyCreateButton />
          </div>
        ) : (
          <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {hosted.map((room) => (
              <RoomCard key={room.id} room={room} />
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="joined-heading">
        <h2 id="joined-heading" className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          {t.dashboard.joinedRooms}
        </h2>
        {joined.length === 0 ? (
          <p className="mt-4 text-sm text-muted-foreground">{t.dashboard.noJoinedRooms}</p>
        ) : (
          <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {joined.map((room) => (
              <RoomCard key={room.id} room={room} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
