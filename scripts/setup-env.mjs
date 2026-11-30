#!/usr/bin/env node
/**
 * Creates a local `.env` from `.env.example`, replacing every `__GENERATE__`
 * placeholder with a cryptographically random secret. Never overwrites an
 * existing `.env` unless `--force` is passed.
 */
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const examplePath = resolve(root, ".env.example");
const envPath = resolve(root, ".env");
const force = process.argv.includes("--force");

if (existsSync(envPath) && !force) {
  console.log(".env already exists — leaving it untouched (use --force to regenerate).");
  process.exit(0);
}

const secrets = {
  POSTGRES_PASSWORD: randomBytes(24).toString("hex"),
  AUTH_SECRET: randomBytes(32).toString("base64"),
  LIVEKIT_API_KEY: `API${randomBytes(6).toString("hex")}`,
  LIVEKIT_API_SECRET: randomBytes(32).toString("base64url"),
  CRON_SECRET: randomBytes(32).toString("base64url"),
};

const output = readFileSync(examplePath, "utf8")
  .split(/\r?\n/)
  .map((line) => {
    const match = /^([A-Z0-9_]+)=__GENERATE__$/.exec(line);
    if (match && secrets[match[1]]) return `${match[1]}=${secrets[match[1]]}`;
    return line.replaceAll("__POSTGRES_PASSWORD__", secrets.POSTGRES_PASSWORD);
  })
  .join("\n");

writeFileSync(envPath, output, { mode: 0o600 });
console.log("Created .env with freshly generated secrets.");
