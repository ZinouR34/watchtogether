/**
 * The WatchTogether server this app connects to. It is built in — people never
 * type an address. It is a public web address, not a secret.
 *
 * Set it to the production address (e.g. "https://watch.example.com" — the
 * APP_DOMAIN of the server, see docs/ORACLE.md, or your DuckDNS name while the server runs on
 * your PC, see docs/HOME-SERVER.md), then rebuild/package the app. While it is
 * empty, the app shows "not configured" unless it is started with
 * `--wt-server=<url>` (development only: `npm run desktop:dev`).
 */
export const PRODUCTION_SERVER_URL = "https://whatch.duckdns.org";
