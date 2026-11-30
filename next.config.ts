import path from "node:path";
import type { NextConfig } from "next";

const projectRoot = path.resolve(process.cwd());

const isDev = process.env.NODE_ENV !== "production";

/** Origins the browser may connect to for LiveKit signalling (ws/wss) and its HTTP fallbacks. */
function liveKitConnectSources(): string[] {
  const raw = process.env.NEXT_PUBLIC_LIVEKIT_URL;
  if (!raw) return [];
  try {
    const url = new URL(raw);
    const secure = url.protocol === "wss:" || url.protocol === "https:";
    const sources = [`${secure ? "wss" : "ws"}://${url.host}`, `${secure ? "https" : "http"}://${url.host}`];
    if (url.hostname.endsWith(".livekit.cloud")) sources.push("wss://*.livekit.cloud", "https://*.livekit.cloud");
    return sources;
  } catch {
    return [];
  }
}

const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "media-src 'self' blob: mediastream:",
  `connect-src 'self' ${liveKitConnectSources().join(" ")}`.trim(),
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(self), display-capture=(self), fullscreen=(self), autoplay=(self), geolocation=()",
  },
  ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]),
];

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: projectRoot,
  poweredByHeader: false,
  serverExternalPackages: ["pg", "@prisma/adapter-pg"],
  turbopack: {
    root: projectRoot,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  experimental: {
    // Next's built-in MCP endpoint also writes every browser console line to
    // .next/dev/logs/next-development.log. In this project that write re-triggered
    // a dev recompile + full page reload on every load (endless refresh loop).
    mcpServer: false,
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
