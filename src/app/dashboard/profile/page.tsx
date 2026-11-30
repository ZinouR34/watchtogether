import type { Metadata } from "next";
import Link from "next/link";
import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/user-avatar";
import { requireUser } from "@/lib/auth/session";
import { formatDate } from "@/lib/format";
import { format, getDictionary } from "@/lib/i18n";
import { getProfileStats } from "@/lib/services/users";

export const metadata: Metadata = { title: "Profile" };

export default async function ProfilePage() {
  const t = getDictionary();
  const user = await requireUser("/dashboard/profile");
  const stats = await getProfileStats(user.id);
  const items = [
    { label: t.profile.roomsHosted, value: stats.roomsHosted },
    { label: t.profile.partiesJoined, value: stats.partiesJoined },
    { label: t.profile.messagesSent, value: stats.messagesSent },
  ];

  return (
    <div className="max-w-3xl">
      <div className="relative overflow-hidden rounded-3xl border border-white/[0.07] bg-charcoal">
        <div className="h-28 bg-[radial-gradient(80%_120%_at_30%_0%,rgb(109_93_252/0.45),transparent),radial-gradient(60%_120%_at_90%_0%,rgb(63_123_245/0.35),transparent)]" />
        <div className="px-6 pb-7 sm:px-8">
          <div className="-mt-10 flex flex-wrap items-end justify-between gap-4">
            <UserAvatar userId={user.id} name={user.name} avatar={user.avatar} size="xl" className="ring-4 ring-charcoal" />
            <Button asChild variant="outline" size="lg" className="px-3.5">
              <Link href="/dashboard/settings">
                <Pencil data-icon="inline-start" />
                {t.profile.editProfile}
              </Link>
            </Button>
          </div>
          <h1 className="font-display mt-4 text-2xl font-bold">{user.name}</h1>
          <p className="text-sm text-muted-foreground">{user.email}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {format(t.profile.memberSince, { date: formatDate(user.createdAt) })}
          </p>
        </div>
      </div>
      <dl className="mt-6 grid grid-cols-3 gap-3">
        {items.map((item) => (
          <div key={item.label} className="rounded-2xl border border-white/[0.07] bg-charcoal p-5">
            <dt className="text-xs text-muted-foreground">{item.label}</dt>
            <dd className="mt-1 font-display text-3xl font-bold tabular">{item.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
