import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Logo } from "@/components/layout/logo";
import { JoinPreview } from "@/components/room/join-preview";
import { RoomUnavailable } from "@/components/room/room-unavailable";
import { WatchRoom } from "@/components/room/watch-room";
import { requireUser } from "@/lib/auth/session";
import { avatarFor } from "@/lib/avatar";
import { AppError } from "@/lib/errors";
import { getDictionary } from "@/lib/i18n";
import { getPublicRoomPreview, getRoomDetails } from "@/lib/services/rooms";
import { idSchema } from "@/lib/validation/room";

export const metadata: Metadata = { title: "Watch party", robots: { index: false } };

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="mx-auto flex h-16 w-full max-w-6xl items-center px-5">
        <Logo href="/dashboard" />
      </header>
      <main id="main" className="flex flex-1 items-center justify-center px-5 pb-16">
        {children}
      </main>
    </div>
  );
}

export default async function RoomPage({ params }: { params: Promise<{ roomId: string }> }) {
  const t = getDictionary();
  const { roomId } = await params;
  if (!idSchema.safeParse(roomId).success) notFound();
  const user = await requireUser(`/room/${roomId}`);

  let room: Awaited<ReturnType<typeof getRoomDetails>> | null = null;
  let failure: AppError | null = null;
  try {
    room = await getRoomDetails(user, roomId);
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    failure = error;
  }

  if (room) {
    return <WatchRoom initialRoom={room} me={{ id: user.id, name: user.name, avatar: avatarFor(user.id, user.avatar) }} />;
  }

  if (failure?.code === "FORBIDDEN") {
    // Non-private room opened by URL by a signed-in non-member: offer to join.
    const preview = await getPublicRoomPreview(user, roomId).catch(() => null);
    if (!preview) notFound();
    return (
      <Shell>
        <JoinPreview preview={preview} />
      </Shell>
    );
  }
  if (!failure || failure.code === "NOT_FOUND") notFound();

  return (
    <Shell>
      <RoomUnavailable title={t.join.notAvailableTitle} message={failure.message} />
    </Shell>
  );
}
