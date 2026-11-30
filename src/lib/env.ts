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
  LIVEKIT_API_KEY: z.string().min(3, "LIVEKIT_API_KEY is required"),
  LIVEKIT_API_SECRET: z.string().min(32, "LIVEKIT_API_SECRET must be at least 32 characters"),
  LIVEKIT_URL: z.url({ message: "LIVEKIT_URL must be an http(s) URL reachable from the server" }),
  NEXT_PUBLIC_LIVEKIT_URL: z
    .string()
    .regex(/^wss?:\/\//, "NEXT_PUBLIC_LIVEKIT_URL must start with ws:// or wss://"),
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
