"use client";

import Link from "next/link";
import { CircleOff, Copy, Film, UserX, WifiOff, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LogoMark } from "@/components/layout/logo";
import { useT } from "@/lib/i18n/client";

export type EndKind = "closed" | "expired" | "removed" | "duplicate" | "disconnected" | "error";

export function EndScreen({ kind, message, onRejoin }: { kind: EndKind; message?: string; onRejoin?: () => void }) {
  const t = useT();
  const content: Record<EndKind, { icon: typeof Film; title: string; body: string }> = {
    closed: { icon: Film, title: t.room.ended, body: t.room.endedByHost },
    expired: { icon: CircleOff, title: t.room.ended, body: t.room.endedExpired },
    removed: { icon: UserX, title: t.room.ended, body: t.room.removed },
    duplicate: { icon: Copy, title: t.room.disconnected, body: t.room.duplicate },
    disconnected: { icon: WifiOff, title: t.room.disconnected, body: t.media.connectionFailed },
    error: { icon: TriangleAlert, title: t.join.notAvailableTitle, body: message ?? t.errors.INTERNAL },
  };
  const { icon: Icon, title, body } = content[kind];

  return (
    <div className="relative flex min-h-dvh flex-col items-center justify-center px-5">
      <Link href="/dashboard" className="absolute left-5 top-4" aria-label="Dashboard">
        <LogoMark />
      </Link>
      <div className="w-full max-w-md rounded-3xl border border-white/[0.08] bg-charcoal p-8 text-center rise-in" role="alert">
        <span className="mx-auto inline-flex size-12 items-center justify-center rounded-2xl bg-white/[0.05] text-muted-foreground">
          <Icon className="size-6" />
        </span>
        <h1 className="font-display mt-4 text-xl font-bold">{title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{body}</p>
        <div className="mt-6 flex flex-col gap-2">
          {onRejoin && (
            <Button variant="brand" size="xl" onClick={onRejoin}>
              {kind === "error" ? t.common.retry : t.room.rejoin}
            </Button>
          )}
          <Button asChild variant="secondary" size="xl">
            <Link href="/dashboard">{t.common.goToDashboard}</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
