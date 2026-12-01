#!/usr/bin/env node
/**
 * `npm run share` — host a watch party for friends anywhere on the internet,
 * straight from this computer:
 *
 *   1. builds the app pointed at LiveKit Cloud (media relay; settings in .env.share)
 *   2. opens a free Cloudflare quick tunnel → public https://….trycloudflare.com URL
 *   3. starts the production server with that URL and prints the link to share
 *
 * Postgres must be running (`npm run infra:up`). Press Ctrl+C to stop sharing.
 * The tunnel URL changes every time, so invite links only work while this runs.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseEnv } from "node:util";

const root = resolve(import.meta.dirname, "..");
const PORT = Number(process.env.SHARE_PORT ?? 3300);
const nextBin = resolve(root, "node_modules/next/dist/bin/next");
const children = [];

function fail(message) {
  console.error(`\n✖ ${message}\n`);
  shutdown(1);
}

function shutdown(code = 0) {
  for (const child of children) {
    if (child.exitCode !== null || child.killed) continue;
    if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    else child.kill("SIGTERM");
  }
  process.exit(code);
}
process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

// --- 1. settings ---------------------------------------------------------------
const envFile = resolve(root, ".env.share");
if (!existsSync(envFile)) {
  fail("Missing .env.share — copy .env.share.example to .env.share and paste your LiveKit Cloud URL, key and secret.");
}
const share = parseEnv(readFileSync(envFile, "utf8"));
const wsUrl = (share.NEXT_PUBLIC_LIVEKIT_URL ?? "").trim();
const apiKey = (share.LIVEKIT_API_KEY ?? "").trim();
const apiSecret = (share.LIVEKIT_API_SECRET ?? "").trim();
if (!/^wss:\/\/[^/\s]+$/.test(wsUrl.replace(/\/$/, ""))) {
  fail("NEXT_PUBLIC_LIVEKIT_URL in .env.share must look like wss://your-project.livekit.cloud");
}
if (!apiKey || !apiSecret) fail("LIVEKIT_API_KEY and LIVEKIT_API_SECRET must be set in .env.share.");

if (spawnSync("cloudflared", ["--version"], { stdio: "ignore" }).error) {
  fail(
    "cloudflared is not installed. Install it once with:\n\n    winget install --id Cloudflare.cloudflared\n\n  then open a new terminal and run `npm run share` again.",
  );
}

const mediaEnv = {
  ...process.env,
  NEXT_PUBLIC_LIVEKIT_URL: wsUrl.replace(/\/$/, ""),
  LIVEKIT_URL: wsUrl.replace(/^wss:/, "https:").replace(/\/$/, ""),
  LIVEKIT_API_KEY: apiKey,
  LIVEKIT_API_SECRET: apiSecret,
};

// --- 2. production build (the LiveKit URL is baked into the client bundle) ------
console.log("\n▶ Building WatchTogether for sharing (about a minute)…\n");
const build = spawnSync(process.execPath, [nextBin, "build"], { cwd: root, env: mediaEnv, stdio: "inherit" });
if (build.status !== 0) fail("Build failed — see the output above.");

// --- 3. public tunnel -------------------------------------------------------------
console.log("\n▶ Opening a Cloudflare tunnel…");
const tunnel = spawn("cloudflared", ["tunnel", "--no-autoupdate", "--url", `http://localhost:${PORT}`], {
  cwd: root,
  stdio: ["ignore", "pipe", "pipe"],
});
children.push(tunnel);
tunnel.on("exit", (code) => {
  console.error(`\n✖ The tunnel stopped (exit code ${code}). Sharing has ended.`);
  shutdown(1);
});

const publicUrl = await new Promise((resolveUrl, reject) => {
  const timer = setTimeout(() => reject(new Error("timed out waiting for the tunnel URL")), 60_000);
  const onData = (chunk) => {
    const match = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(chunk.toString());
    if (match) {
      clearTimeout(timer);
      resolveUrl(match[0]);
    }
  };
  tunnel.stdout.on("data", onData);
  tunnel.stderr.on("data", onData);
}).catch((error) => fail(`Could not open the tunnel: ${error.message}`));

// --- 4. production server ---------------------------------------------------------
const server = spawn(process.execPath, [nextBin, "start", "-p", String(PORT)], {
  cwd: root,
  env: {
    ...mediaEnv,
    APP_URL: publicUrl,
    AUTH_URL: publicUrl,
    AUTH_TRUST_HOST: "true",
  },
  stdio: ["ignore", "inherit", "inherit"],
});
children.push(server);
server.on("exit", (code) => {
  console.error(`\n✖ The app server stopped (exit code ${code}).`);
  shutdown(1);
});

// Wait until the app answers through the tunnel, then print the link.
const deadline = Date.now() + 90_000;
let ready = false;
while (Date.now() < deadline && !ready) {
  try {
    const res = await fetch(`${publicUrl}/api/health`, { signal: AbortSignal.timeout(5000) });
    ready = res.status === 200 || res.status === 503;
    if (res.status === 503) console.warn("\n⚠ Health check reports a problem:", await res.text());
  } catch {
    await new Promise((r) => setTimeout(r, 2000));
  }
}
if (!ready) fail("The app did not become reachable through the tunnel.");

console.log(`
──────────────────────────────────────────────────────────────
  ✔ WatchTogether is online at:

      ${publicUrl}

  1. Open that link yourself (not localhost) and sign in.
  2. Create a room and copy the invite link from "Invite friends".
  3. Send the invite link to your friend.

  Keep this window open during the party. Ctrl+C stops sharing.
──────────────────────────────────────────────────────────────
`);
