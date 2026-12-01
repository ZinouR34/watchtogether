"use client";

import { forwardRef } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

type Props = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  tone?: "default" | "active" | "danger" | "off";
};

/** Round icon button used in the room control bar, always labelled + tooltipped. */
export const ControlButton = forwardRef<HTMLButtonElement, Props>(function ControlButton(
  { label, tone = "default", className, children, ...props },
  ref,
) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          ref={ref}
          type="button"
          aria-label={label}
          className={cn(
            "inline-flex size-10 shrink-0 items-center justify-center rounded-full border transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/60 disabled:cursor-not-allowed disabled:opacity-40 sm:size-11 [&_svg]:size-[18px] sm:[&_svg]:size-5",
            tone === "default" && "border-white/[0.08] bg-white/[0.06] text-foreground hover:bg-white/[0.12]",
            tone === "active" && "border-violet/50 bg-violet/20 text-white hover:bg-violet/30",
            tone === "off" && "border-tally/30 bg-tally/15 text-[#ff8f9a] hover:bg-tally/25",
            tone === "danger" && "border-transparent bg-tally text-white hover:bg-tally/85",
            className,
          )}
          {...props}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="top">{label}</TooltipContent>
    </Tooltip>
  );
});
