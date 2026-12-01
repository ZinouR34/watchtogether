import type { Metadata } from "next";
import { AppShell } from "@/components/app/app-shell";
import { requireUser } from "@/lib/auth/session";
import { getAppBootstrap } from "@/lib/services/bootstrap";

export const metadata: Metadata = { title: "WatchTogether", robots: { index: false } };

/**
 * The signed-in app. The layout (and with it the voice connection) stays
 * mounted while you move between friends, groups and channels.
 */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser("/app");
  const initial = await getAppBootstrap(user);
  return <AppShell initial={initial}>{children}</AppShell>;
}
