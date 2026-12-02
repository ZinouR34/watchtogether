import "server-only";
import { z } from "zod";

/**
 * Server environment validation. Evaluated lazily (on first use) so that
 * `next build` does not require runtime secrets.
 */
const serverEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.url({ message: "APP_URL must be an absolute URL, e.g. http://localhost:3000" }),
  DATABASE_URL: z
    .string()
    .min(1, "DATABASE_URL is required")
    .refine((v) => /^postgres(ql)?:\/\//.test(v), "DATABASE_URL must be a PostgreSQL URL"),
  AUTH_SECRET: z.string().min(32, "AUTH_SECRET must be at least 32 characters"),
  /** Shared with the media server (media-server/): join tokens, webhooks, control API. */
  MEDIA_SECRET: z.string().min(32, "MEDIA_SECRET must be at least 32 characters"),
  /** The media server's private control API, as reached from this server. */
  MEDIA_API_URL: z.url({ message: "MEDIA_API_URL must be an http(s) URL reachable from the server" }),
  /** Signalling URL browsers connect to. */
  NEXT_PUBLIC_MEDIA_URL: z
    .string()
    .regex(/^wss?:\/\//, "NEXT_PUBLIC_MEDIA_URL must start with ws:// or wss://"),
  CRON_SECRET: z.string().min(16).optional(),
  ROOM_CLEANUP_INTERVAL_MS: z.coerce.number().int().min(0).default(300_000),
  TRUST_PROXY: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

let cached: ServerEnv | undefined;

export function getEnv(): ServerEnv {
  if (cached) return cached;
  const parsed = serverEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    throw new Error(`Invalid environment configuration:\n${z.prettifyError(parsed.error)}`);
  }
  cached = parsed.data;
  return cached;
}

/** Test helper: forget the cached env so tests can change process.env. */
export function resetEnvCache() {
  cached = undefined;
}
