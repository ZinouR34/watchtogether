"use client";

import { useState } from "react";
import Link from "next/link";
import { Plus, Volume2 } from "lucide-react";
import { LogoMark } from "@/components/layout/logo";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useVoice } from "@/components/voice/voice-context";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { useAppState } from "./app-state";
import { CreateGroupDialog } from "./dialogs";
import { GroupIcon } from "./group-icon";

function RailItem({
  label,
  active,
  badge,
  dot,
  children,
}: {
  label: string;
  active: boolean;
  badge?: number;
  dot?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div className="group/rail relative flex w-full justify-center">
          <span
            aria-hidden="true"
            className={cn(
              "absolute start-0 top-1/2 w-1 -translate-y-1/2 rounded-e-full bg-white transition-all",
              active ? "h-9" : dot ? "h-2" : "h-0 group-hover/rail:h-5",
            )}
          />
          {children}
          {!!badge && (
            <span className="pointer-events-none absolute -bottom-0.5 end-2.5 flex min-w-5 items-center justify-center rounded-full border-[3px] border-ink bg-tally px-1 text-[11px] font-bold text-white tabular">
              {badge > 99 ? "99+" : badge}
            </span>
          )}
        </div>
      </TooltipTrigger>
      <TooltipContent side="right" className="font-semibold">
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

/** Far-left bar: Friends home, every group, and "create a group". */
export function GroupRail({ activeGroupId }: { activeGroupId: string | null }) {
  const t = useT();
  const { groups, requests, invites, unread } = useAppState();
  const voice = useVoice();
  const [creating, setCreating] = useState(false);
  const pending = requests.filter((r) => r.direction === "incoming").length + invites.length;

  return (
    <nav className="flex w-[72px] shrink-0 flex-col items-center gap-2 overflow-y-auto bg-ink py-3" aria-label={t.app.groups}>
      <RailItem label={t.app.home} active={!activeGroupId} badge={pending}>
        <Link
          href="/app"
          aria-label={t.app.home}
          data-testid="rail-home"
          className={cn(
            "flex size-12 items-center justify-center transition-all duration-200",
            !activeGroupId ? "rounded-xl bg-violet" : "rounded-3xl bg-charcoal hover:rounded-xl hover:bg-violet",
          )}
        >
          <LogoMark className="size-7" />
        </Link>
      </RailItem>

      <span className="h-0.5 w-8 shrink-0 rounded-full bg-white/[0.08]" aria-hidden="true" />

      {groups.map((group) => {
        const active = group.id === activeGroupId;
        const hasUnread = group.channels.some((c) => (unread[c.id] ?? 0) > 0);
        const talkingHere = voice.groupId === group.id && voice.status !== "idle";
        return (
          <RailItem key={group.id} label={group.name} active={active} dot={hasUnread}>
            <Link href={`/app/${group.id}`} aria-label={group.name} data-testid="rail-group" className="relative">
              <GroupIcon
                group={group}
                className={cn("transition-all duration-200", active ? "rounded-xl" : "rounded-3xl hover:rounded-xl")}
              />
              {talkingHere && (
                <span className="absolute -bottom-0.5 -end-0.5 flex size-5 items-center justify-center rounded-full border-[3px] border-ink bg-signal">
                  <Volume2 className="size-2.5 text-ink" />
                </span>
              )}
            </Link>
          </RailItem>
        );
      })}

      <RailItem label={t.app.createGroup} active={false}>
        <button
          type="button"
          onClick={() => setCreating(true)}
          aria-label={t.app.createGroup}
          data-testid="create-group-button"
          className="flex size-12 items-center justify-center rounded-3xl bg-charcoal text-signal transition-all duration-200 hover:rounded-xl hover:bg-signal hover:text-ink"
        >
          <Plus className="size-6" />
        </button>
      </RailItem>
      <CreateGroupDialog open={creating} onOpenChange={setCreating} />
    </nav>
  );
}
