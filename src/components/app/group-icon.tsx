import { AVATAR_GRADIENTS, avatarFor, initials } from "@/lib/avatar";
import { cn } from "@/lib/utils";

/** A group's icon: its initials on the group's gradient (no uploaded images). */
export function GroupIcon({
  group,
  size = "md",
  className,
}: {
  group: { id: string; name: string; icon: string };
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 select-none items-center justify-center bg-gradient-to-br font-display font-bold text-white",
        AVATAR_GRADIENTS[avatarFor(group.id, group.icon)],
        size === "sm" && "size-8 rounded-lg text-[11px]",
        size === "md" && "size-12 text-sm",
        size === "lg" && "size-16 rounded-2xl text-xl",
        className,
      )}
    >
      {initials(group.name).slice(0, 3)}
    </span>
  );
}
