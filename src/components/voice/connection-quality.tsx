"use client";

import { useConnectionQualityIndicator } from "@livekit/components-react";
import { ConnectionQuality, type Participant } from "livekit-client";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

const LABELS: Record<ConnectionQuality, string> = {
  [ConnectionQuality.Excellent]: "Excellent",
  [ConnectionQuality.Good]: "Good",
  [ConnectionQuality.Poor]: "Poor",
  [ConnectionQuality.Lost]: "Lost",
  [ConnectionQuality.Unknown]: "Measuring…",
};

const BARS: Record<ConnectionQuality, number> = {
  [ConnectionQuality.Excellent]: 3,
  [ConnectionQuality.Good]: 2,
  [ConnectionQuality.Poor]: 1,
  [ConnectionQuality.Lost]: 0,
  [ConnectionQuality.Unknown]: 0,
};

/** Three-bar network quality meter fed by LiveKit's per-participant quality score. */
export function ConnectionQualityBars({ participant, className }: { participant: Participant; className?: string }) {
  const { quality } = useConnectionQualityIndicator({ participant });
  const bars = BARS[quality];
  const color =
    quality === ConnectionQuality.Excellent || quality === ConnectionQuality.Good
      ? "bg-signal"
      : quality === ConnectionQuality.Poor
        ? "bg-amber-400"
        : "bg-tally";
  return (
    <span className={cn("inline-flex h-3.5 items-end gap-[2px]", className)} aria-label={LABELS[quality]} role="img">
      {[1, 2, 3].map((i) => (
        <span
          key={i}
          className={cn("w-[3px] rounded-sm", i <= bars ? color : "bg-white/15")}
          style={{ height: `${i * 33}%` }}
        />
      ))}
    </span>
  );
}

export function ConnectionQualityBadge({ participant, label }: { participant: Participant; label: string }) {
  const { quality } = useConnectionQualityIndicator({ participant });
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0} className="inline-flex h-8 items-center rounded-lg px-2 hover:bg-white/[0.05]">
          <ConnectionQualityBars participant={participant} />
        </span>
      </TooltipTrigger>
      <TooltipContent>
        {label}: {LABELS[quality]}
      </TooltipContent>
    </Tooltip>
  );
}

export function connectionQualityLabel(quality: ConnectionQuality) {
  return LABELS[quality];
}
