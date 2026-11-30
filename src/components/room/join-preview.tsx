"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, Users } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/user-avatar";
import { ApiError, apiFetch } from "@/lib/api/client";
import { format, useT } from "@/lib/i18n/client";
import type { JoinPreviewDto } from "@/types/api";

/** Invitation landing card: who invited you, to what, and a single join action. */
export function JoinPreview({ preview, inviteCode }: { preview: JoinPreviewDto; inviteCode?: string }) {
  const t = useT();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  const unavailable =
    preview.isRemoved ? t.errors.REMOVED_FROM_ROOM
    : preview.status === "CLOSED" ? t.errors.ROOM_CLOSED
    : preview.status === "EXPIRED" ? t.errors.ROOM_EXPIRED
    : null;
  const full =
    !preview.isMember && preview.onlineViewers !== null && preview.onlineViewers >= preview.maxParticipants;

  async function join() {
    setPending(true);
    setError(undefined);
    try {
      const body = inviteCode ? { invite: inviteCode } : { roomId: preview.roomId };
      const { roomId } = await apiFetch<{ roomId: string }>("/api/rooms/join", { method: "POST", body });
      router.push(`/room/${roomId}`);
    } catch (err) {
      setPending(false);
      setError(err instanceof ApiError ? err.message : t.errors.INTERNAL);
    }
  }

  return (
    <div className="mx-auto w-full max-w-md rise-in">
      <div className="relative overflow-hidden rounded-3xl border border-white/[0.08] bg-charcoal p-8 text-center">
        <div className="pointer-events-none absolute inset-x-0 -top-24 h-48 bg-[radial-gradient(closest-side,rgb(109_93_252/0.35),transparent)]" />
        <div className="relative flex flex-col items-center">
          <UserAvatar userId={preview.host.id} name={preview.host.name} avatar={preview.host.avatar} size="lg" />
          <p className="mt-4 text-sm text-muted-foreground">{format(t.join.invitedBy, { host: preview.host.name })}</p>
          <h1 className="font-display mt-1 text-2xl font-bold break-words">{preview.name}</h1>
          {preview.onlineViewers !== null && !unavailable && (
            <p className="mt-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground">
              <Users className="size-4" />
              <span className="tabular">
                {format(t.join.viewersOnline, { count: preview.onlineViewers, max: preview.maxParticipants })}
              </span>
            </p>
          )}

          {unavailable ? (
            <>
              <Alert variant="destructive" className="mt-6 text-start">
                <AlertDescription>{unavailable}</AlertDescription>
              </Alert>
              <Button asChild variant="secondary" size="xl" className="mt-6 w-full">
                <Link href="/dashboard">{t.common.goToDashboard}</Link>
              </Button>
            </>
          ) : preview.isMember || preview.isHost ? (
            <>
              <p className="mt-6 text-sm text-muted-foreground">{t.join.alreadyMember}</p>
              <Button asChild variant="brand" size="xl" className="mt-4 w-full">
                <Link href={`/room/${preview.roomId}`}>{t.join.openRoom}</Link>
              </Button>
            </>
          ) : (
            <>
              {(error || full) && (
                <Alert variant="destructive" className="mt-6 text-start">
                  <AlertDescription>{error ?? t.errors.ROOM_FULL}</AlertDescription>
                </Alert>
              )}
              <Button variant="brand" size="xl" className="mt-6 w-full" onClick={join} disabled={pending}>
                {pending && <Loader2 className="animate-spin" data-icon="inline-start" />}
                {pending ? t.join.submitting : t.join.joinNow}
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
