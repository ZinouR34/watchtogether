import { AVATAR_GRADIENTS, avatarFor, initials } from "@/lib/avatar";
import { cn } from "@/lib/utils";

type Props = {
  userId: string;
  name: string;
  avatar?: string | null;
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  speaking?: boolean;
  className?: string;
};

const sizes = {
  xs: "size-6 text-[10px]",
  sm: "size-8 text-xs",
  md: "size-10 text-sm",
  lg: "size-14 text-lg",
  xl: "size-20 text-2xl",
};

export function UserAvatar({ userId, name, avatar, size = "sm", speaking, className }: Props) {
  const key = avatarFor(userId, avatar);
  return (
    <span
      role="img"
      aria-label={name}
      className={cn(
        "relative inline-flex shrink-0 select-none items-center justify-center rounded-full bg-gradient-to-br font-semibold text-white ring-2 ring-transparent transition-shadow",
        AVATAR_GRADIENTS[key],
        sizes[size],
        speaking && "ring-signal shadow-[0_0_0_4px_rgb(52_211_153/0.25)]",
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}
