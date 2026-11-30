import type { Metadata } from "next";
import { Logo } from "@/components/layout/logo";
import { JoinPreview } from "@/components/room/join-preview";
import { RoomUnavailable } from "@/components/room/room-unavailable";
import { requireUser } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { getDictionary } from "@/lib/i18n";
import { getInvitePreview } from "@/lib/services/rooms";
import { INVITE_CODE_PATTERN } from "@/lib/validation/room";

export const metadata: Metadata = { title: "Join a watch party", robots: { index: false } };

export default async function JoinPage({ params }: { params: Promise<{ code: string }> }) {
  const t = getDictionary();
  const { code } = await params;
  const user = await requireUser(`/join/${encodeURIComponent(code)}`);

  let preview: Awaited<ReturnType<typeof getInvitePreview>> | null = null;
  let errorMessage: string = t.errors.INVITE_INVALID;
  if (INVITE_CODE_PATTERN.test(code)) {
    try {
      preview = await getInvitePreview(user, code);
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      errorMessage = error.message;
    }
  }
  const content = preview ? (
    <JoinPreview preview={preview} inviteCode={code} />
  ) : (
    <RoomUnavailable title={t.join.notAvailableTitle} message={errorMessage} />
  );

  return (
    <div className="relative flex min-h-dvh flex-col">
      <header className="mx-auto flex h-16 w-full max-w-6xl items-center px-5">
        <Logo href="/dashboard" />
      </header>
      <main id="main" className="flex flex-1 items-center justify-center px-5 pb-16">
        {content}
      </main>
    </div>
  );
}
