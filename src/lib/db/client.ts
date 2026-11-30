import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { getEnv } from "@/lib/env";

const globalForPrisma = globalThis as unknown as { __wtPrisma?: PrismaClient };

export function createPrismaClient(connectionString: string) {
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString }),
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });
}

function getClient(): PrismaClient {
  if (!globalForPrisma.__wtPrisma) {
    globalForPrisma.__wtPrisma = createPrismaClient(getEnv().DATABASE_URL);
  }
  return globalForPrisma.__wtPrisma;
}

/**
 * Lazily-initialised Prisma client singleton. The proxy defers connecting (and
 * env validation) until the first query, which keeps `next build` secret-free
 * and reuses one pool across hot reloads in development.
 */
export const db: PrismaClient = new Proxy({} as PrismaClient, {
  get(_target, prop) {
    const client = getClient();
    const value = Reflect.get(client, prop, client);
    return typeof value === "function" ? value.bind(client) : value;
  },
});

export async function disconnectDb() {
  await globalForPrisma.__wtPrisma?.$disconnect();
  globalForPrisma.__wtPrisma = undefined;
}
