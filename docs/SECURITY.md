# WatchTogether — Security Model & Audit

This document records the controls implemented and the result of the security
review performed during Phase 6.

## Controls

| Area | Control | Where |
|---|---|---|
| Passwords | bcrypt, cost 12; timing-equalised comparison for unknown emails | `lib/auth/password.ts` |
| Sessions | Auth.js JWT (encrypted, httpOnly, SameSite=Lax cookie, 7-day max age). Every server read re-validates the user in Postgres and compares `sessionVersion` → password change / "sign out everywhere" revokes all sessions instantly | `lib/auth/*` |
| Route protection | Proxy redirect (optimistic) + server-side `requireUser` / `requireApiUser` on every page and API | `proxy.ts`, `lib/auth/session.ts` |
| Authorization | Pure rule set (friendship, group membership, owner-only actions, last text channel, invite rules) used by all services; actor is always the session user, never a client-supplied id | `lib/services/permissions.ts` |
| Private groups | Non-members get **404** for groups, channels, messages and voice tokens (no existence leak); you can only invite your **friends**, and they must accept | `services/groups.ts`, `services/invites.ts` |
| Media permissions | Enforced by our media server from the signed join token: one room, one identity, publish microphone + screen + screen sound only (one track each, right kind); name/avatar come from the token; every request validated (zod) and rate-limited per socket | `lib/media/tokens.ts`, `media-server/src/room.ts`, `validation.ts` |
| Tokens | HS256, signed server-side only with a key derived from `MEDIA_SECRET` (exact header required — no `alg: none`), 10 min to join, scoped to one voice channel; the secret never reaches clients | `/api/voice/token`, `lib/media/keys.ts` |
| Media control API | Private port (7879, never published), bearer key derived from `MEDIA_SECRET`, constant-time comparison | `media-server/src/servers.ts` |
| Live events | The event stream only carries events addressed to the signed-in user (group events to members, friend events to the two people involved, presence to friends / co-members); streams close on sign-out-everywhere / password change | `lib/realtime/hub.ts`, `services/audience.ts` |
| Input validation | Zod on every body/param/query; display text stripped of control & bidi-override characters; ids and invite codes regex-checked | `lib/validation/*` |
| XSS | React escaping only — no `dangerouslySetInnerHTML`; CSP; avatars are preset keys, no user URLs | `next.config.ts` |
| CSRF | SameSite=Lax cookies + Origin / Sec-Fetch-Site check on every non-GET API call; JSON-only bodies | `lib/api/handler.ts` |
| Rate limiting | Postgres fixed windows: login (per email, per IP), sign-up (per IP, per email), friend requests, group creation, group actions, invites, messages (8/10 s per user/channel + duplicate rejection), voice tokens and state, account changes | `lib/rate-limit.ts` |
| Webhooks | HMAC-SHA256 over timestamp + body (own derived key), constant-time check, 5-minute replay window; unsigned/altered/old requests → 401 | `/api/media/webhook` |
| Cron | Bearer secret compared in constant time | `/api/cron/cleanup` |
| Headers | CSP, X-Frame-Options DENY, frame-ancestors 'none', nosniff, Referrer-Policy, Permissions-Policy (camera off; mic/display-capture self), HSTS in production | `next.config.ts` |
| Errors | Uniform `{error:{code,message}}`; 500s log server-side and return a generic message | `lib/api/handler.ts` |
| Secrets | No credentials in code; `.env` git-ignored; `setup:env` generates random secrets; env validated at startup | `lib/env.ts`, `scripts/setup-env.mjs` |
| Open redirects | `callbackUrl` restricted to same-site relative paths | `lib/safe-redirect.ts` |
| DRM | Protected content is never bypassed — browsers black it out in captures and the app does not attempt otherwise | — |

## Audit findings & decisions

| # | Finding | Status |
|---|---|---|
| 1 | Room page with a `loading.tsx` boundary streamed **200** before `notFound()` for private rooms (content was correct, status wasn't) | Fixed — boundary removed; e2e test asserts 404 |
| 2 | IP-based limits would collapse into one global bucket when the client IP is unknown (DoS on login) | Fixed — IP limits are skipped unless `TRUST_PROXY=true`; per-account limits always apply |
| 3 | Clients could spoof chat if they could publish data in voice rooms | Prevented — `canPublishData: false` for everyone; all text goes through the API |
| 4 | A revoked JWT could still read `/api/auth/session` (Auth.js built-in) | Accepted — it only echoes id/name/email of the same user; every data access path re-validates `sessionVersion` |
| 5 | Login lockout per email (10 / 15 min) can be triggered by an attacker who knows the email | Accepted trade-off vs brute force; window is short |
| 6 | Sign-up reveals whether an email or username is registered; "add friend" reveals whether a username exists | Accepted — usernames are public handles by design; both paths are rate-limited |
| 7 | bcrypt only uses the first 72 bytes of a password | Accepted — limit documented; max password length is 128 characters |
| 8 | CSP uses `'unsafe-inline'` for scripts (Next.js inline bootstrap) | Accepted — could move to nonce-based CSP (forces dynamic rendering of every page) |
| 9 | Voice capacity check + connect is not atomic | Mitigated — the media server enforces a hard cap of 25 people per voice room |
| 10 | `npm audit`: 3 "high" advisories, all the same ReDoS in `effect` (GHSA-7589-6fvf-x4pw) reached via `prisma` → `@prisma/config` | Accepted — only the Prisma **CLI** parses its own trusted config with it; no user input reaches that code at runtime. npm's suggested fix downgrades to Prisma 6. Re-check on the next Prisma release |
| 11 | Camera blocked by `Permissions-Policy: camera=()` | Intentional — the product never uses cameras (verified: a camera request from the app origin is denied) |

## Reporting

Security issues should be reported privately to the maintainers rather than in
public issues.
