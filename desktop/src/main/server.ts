/**
 * Parsing of what the user types on the connect screen: a server address
 * ("party.example.com", "https://…trycloudflare.com") or a link into the app.
 * Pure functions — unit tested in server.test.ts.
 */

export type ServerTarget = {
  /** Origin the app trusts for navigation, permissions and the desktop bridge. */
  origin: string;
  /** First page to open. */
  url: string;
};

export type ParseResult = { ok: true; target: ServerTarget } | { ok: false; error: string };

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])$/i;

export function isLocalHostname(hostname: string): boolean {
  return LOCAL_HOST.test(hostname) || hostname.toLowerCase().endsWith(".localhost");
}

export function parseServerInput(input: string): ParseResult {
  let text = input.trim();
  if (!text) return { ok: false, error: "Paste your WatchTogether server address." };

  if (!/^[a-z][a-z\d+.-]*:\/\//i.test(text)) {
    const host = text.split(/[/:?#]/, 1)[0] ?? "";
    text = `${isLocalHostname(host) ? "http" : "https"}://${text}`;
  }

  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return { ok: false, error: "That doesn't look like a web address." };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return { ok: false, error: "Use an https:// address." };
  }
  if (url.username || url.password) {
    return { ok: false, error: "Addresses containing a user name or password aren't supported." };
  }
  if (!url.hostname || (!url.hostname.includes(".") && !isLocalHostname(url.hostname))) {
    return { ok: false, error: "That doesn't look like a web address." };
  }
  // Screen capture and the microphone only work in a secure context.
  if (url.protocol === "http:" && !isLocalHostname(url.hostname)) {
    return {
      ok: false,
      error: "Use the https:// address — screen sharing and the microphone only work over a secure connection.",
    };
  }

  url.hash = "";
  // Links into the app open where they point; a bare address opens the app
  // (the server sends signed-out visitors to the login page first).
  const keepPath = /^\/app(\/|$)/.test(url.pathname);
  return { ok: true, target: { origin: url.origin, url: keepPath ? url.href : `${url.origin}/app` } };
}

/** Normalised origin of a URL, or null when it isn't a valid http(s) URL. */
export function originOf(raw: string): string | null {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" || url.protocol === "http:" ? url.origin : null;
  } catch {
    return null;
  }
}
