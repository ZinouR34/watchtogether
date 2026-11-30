import Link from "next/link";
import { cn } from "@/lib/utils";

/** Mark: a lit screen above a row of three seats. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn("size-7", className)}>
      <defs>
        <linearGradient id="wt-screen" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8b7dff" />
          <stop offset="1" stopColor="#3f7bf5" />
        </linearGradient>
      </defs>
      <rect x="3" y="4" width="26" height="15" rx="3.5" fill="url(#wt-screen)" />
      <path d="M13.5 8.6v6.8l5.6-3.4z" fill="#fff" fillOpacity="0.92" />
      <circle cx="9" cy="25.5" r="2.6" fill="#ececf3" fillOpacity="0.55" />
      <circle cx="16" cy="25.5" r="2.6" fill="#ececf3" fillOpacity="0.85" />
      <circle cx="23" cy="25.5" r="2.6" fill="#ececf3" fillOpacity="0.55" />
    </svg>
  );
}

export function Logo({ href = "/", className }: { href?: string; className?: string }) {
  return (
    <Link
      href={href}
      className={cn("group inline-flex items-center gap-2.5 rounded-md outline-offset-4", className)}
      aria-label="WatchTogether home"
    >
      <LogoMark />
      <span className="font-display text-[15px] font-bold tracking-tight">WatchTogether</span>
    </Link>
  );
}
