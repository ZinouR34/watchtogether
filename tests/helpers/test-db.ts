import { execSync } from "node:child_process";
import path from "node:path";
import { config as loadEnv } from "dotenv";
import pg from "pg";

// Test runners are always started from the project root.
const root = process.cwd();

/** Load `.env` (if present) without overriding variables already set (CI). */
export function loadTestEnv() {
  loadEnv({ path: path.join(root, ".env"), quiet: true });
}

/** Derive a sibling database URL, e.g. …/watchtogether → …/watchtogether_test. */
export function databaseUrlFor(suffix: string): string {
  const explicit = suffix === "test" ? process.env.DATABASE_URL_TEST : process.env.DATABASE_URL_E2E;
  if (explicit) return explicit;
  const base = process.env.DATABASE_URL;
  if (!base) throw new Error("DATABASE_URL is not set — run `npm run setup:env` and start docker compose.");
  const url = new URL(base);
  url.pathname = `${url.pathname.replace(/\/$/, "")}_${suffix}`;
  return url.toString();
}

/** Create the database if needed and apply all migrations to it. */
export async function prepareDatabase(databaseUrl: string) {
  const target = new URL(databaseUrl);
  const dbName = target.pathname.slice(1);
  if (!/^[a-zA-Z0-9_]+$/.test(dbName)) throw new Error(`Refusing to create database with unsafe name: ${dbName}`);

  const admin = new URL(databaseUrl);
  admin.pathname = "/postgres";
  admin.search = "";
  const client = new pg.Client({ connectionString: admin.toString() });
  await client.connect();
  try {
    const exists = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [dbName]);
    if (exists.rowCount === 0) await client.query(`CREATE DATABASE "${dbName}"`);
  } finally {
    await client.end();
  }

  execSync("npx prisma migrate deploy", {
    cwd: root,
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "pipe",
  });
}
