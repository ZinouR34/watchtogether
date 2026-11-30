/** Avatar presets: users pick a gradient; initials are rendered on top. No uploads/URLs. */
export const AVATAR_KEYS = [
  "violet",
  "ocean",
  "sunset",
  "forest",
  "rose",
  "amber",
  "aurora",
  "slate",
] as const;

export type AvatarKey = (typeof AVATAR_KEYS)[number];

export const AVATAR_GRADIENTS: Record<AvatarKey, string> = {
  violet: "from-violet-500 to-indigo-600",
  ocean: "from-sky-500 to-blue-700",
  sunset: "from-orange-400 to-pink-600",
  forest: "from-emerald-400 to-teal-700",
  rose: "from-rose-400 to-fuchsia-600",
  amber: "from-amber-300 to-orange-600",
  aurora: "from-cyan-400 to-violet-600",
  slate: "from-slate-400 to-slate-700",
};

export function isAvatarKey(value: unknown): value is AvatarKey {
  return typeof value === "string" && (AVATAR_KEYS as readonly string[]).includes(value);
}

/** Deterministic fallback so users without a chosen avatar still get a stable color. */
export function avatarFor(userId: string, avatar?: string | null): AvatarKey {
  if (isAvatarKey(avatar)) return avatar;
  let hash = 0;
  for (let i = 0; i < userId.length; i++) hash = (hash * 31 + userId.charCodeAt(i)) >>> 0;
  return AVATAR_KEYS[hash % AVATAR_KEYS.length];
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = Array.from(parts[0])[0] ?? "";
  const last = parts.length > 1 ? (Array.from(parts[parts.length - 1])[0] ?? "") : "";
  return (first + last).toUpperCase();
}
