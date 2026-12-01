"use client";

import { useState, type ReactNode } from "react";
import { useParams, usePathname } from "next/navigation";
import { Menu, WifiOff } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { VoiceProvider } from "@/components/voice/voice-context";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useT } from "@/lib/i18n/client";
import type { AppBootstrapDto } from "@/types/api";
import { AppProvider, useAppState } from "./app-state";
import { GroupRail } from "./group-rail";
import { GroupSidebar, HomeSidebar } from "./sidebar";
import { UserPanel, VoicePanel } from "./user-panel";

/**
 * The app frame: group bar · sidebar (friends or the group's channels, voice
 * panel, your account) · the current page. Mounted once for the whole app, so
 * the voice connection survives navigation.
 */
export function AppShell({ initial, children }: { initial: AppBootstrapDto; children: ReactNode }) {
  return (
    <AppProvider initial={initial}>
      <VoiceProvider>
        <Frame>{children}</Frame>
      </VoiceProvider>
    </AppProvider>
  );
}

function Navigation() {
  const params = useParams<{ groupId?: string }>();
  const groupId = typeof params.groupId === "string" ? params.groupId : null;
  return (
    <div className="flex h-full min-h-0">
      <GroupRail activeGroupId={groupId} />
      <aside className="flex w-60 shrink-0 flex-col bg-charcoal" aria-label="Channels">
        {groupId ? <GroupSidebar groupId={groupId} /> : <HomeSidebar />}
        <VoicePanel />
        <UserPanel />
      </aside>
    </div>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const t = useT();
  const { live, epoch } = useAppState();
  const wide = useMediaQuery("(min-width: 768px)");
  const pathname = usePathname();
  const [drawer, setDrawer] = useState<{ open: boolean; path: string }>({ open: false, path: pathname });
  // Close the mobile drawer whenever the page changes.
  const drawerOpen = drawer.open && drawer.path === pathname;

  return (
    <div className="flex h-dvh overflow-hidden bg-ink text-foreground" data-testid="app-shell">
      {wide ? (
        <Navigation />
      ) : (
        <Sheet open={drawerOpen} onOpenChange={(open) => setDrawer({ open, path: pathname })}>
          <SheetContent side="left" className="w-auto max-w-none border-0 p-0 [&>button]:hidden">
            <SheetTitle className="sr-only">{t.common.appName}</SheetTitle>
            <SheetDescription className="sr-only">{t.app.groups}</SheetDescription>
            <Navigation />
          </SheetContent>
        </Sheet>
      )}
      <main id="main" className="relative flex min-w-0 flex-1 flex-col bg-[#0b0b11]">
        {!wide && (
          <button
            type="button"
            onClick={() => setDrawer({ open: true, path: pathname })}
            className="absolute start-2 top-2.5 z-20 rounded-lg p-1.5 text-muted-foreground hover:bg-white/[0.06] hover:text-foreground"
            aria-label={t.app.groups}
          >
            <Menu className="size-5" />
          </button>
        )}
        {!live && epoch > 0 && (
          <div role="status" className="flex items-center justify-center gap-2 bg-amber-500/15 px-4 py-1 text-xs text-amber-200">
            <WifiOff className="size-3.5" />
            {t.app.reconnecting}
          </div>
        )}
        {children}
      </main>
    </div>
  );
}
