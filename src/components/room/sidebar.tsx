"use client";

import { ChatPanel } from "@/components/chat/chat-panel";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { ParticipantsPanel } from "./participants-panel";
import { RoomInfoPanel } from "./room-info-panel";
import { useRoomUi, type SidebarTab } from "./room-ui-context";

export function Sidebar({ inDrawer = false }: { inDrawer?: boolean }) {
  const t = useT();
  const { sidebarTab, setSidebarTab, chat, members } = useRoomUi();
  const online = members.filter((m) => m.online).length;

  return (
    <Tabs
      value={sidebarTab}
      onValueChange={(v) => setSidebarTab(v as SidebarTab)}
      className="flex h-full min-h-0 w-full flex-col gap-0"
    >
      <div className={cn("shrink-0 border-b border-white/[0.06] p-3", inDrawer && "pe-12")}>
        <TabsList className="grid w-full grid-cols-3">
          <TabsTrigger value="chat" data-testid="tab-chat">
            {t.room.tabsChat}
            {chat.unread > 0 && sidebarTab !== "chat" && <span className="size-1.5 rounded-full bg-tally" />}
          </TabsTrigger>
          <TabsTrigger value="people" data-testid="tab-people">
            {t.room.tabsPeople}
            <span className="text-muted-foreground tabular">{online || ""}</span>
          </TabsTrigger>
          <TabsTrigger value="info" data-testid="tab-info">
            {t.room.tabsInfo}
          </TabsTrigger>
        </TabsList>
      </div>
      <TabsContent value="chat" className="min-h-0 flex-1">
        <ChatPanel />
      </TabsContent>
      <TabsContent value="people" className="min-h-0 flex-1 overflow-y-auto">
        <ParticipantsPanel />
      </TabsContent>
      <TabsContent value="info" className="min-h-0 flex-1 overflow-y-auto">
        <RoomInfoPanel />
      </TabsContent>
    </Tabs>
  );
}
