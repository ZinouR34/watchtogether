# WatchTogether — Security Model & Audit

This document records the controls implemented and the result of the security
review performed during Phase 6.

## Controls

| Area | Control | Where |
|---|---|---|
| Passwords | bcrypt, cost 12; timing-equalised comparison for unknown emails | `lib/auth/password.ts` |
| Sessions | Auth.js JWT (encrypted, httpOnly, SameSite=Lax cookie, 7-day max age). Every server read re-validates the user in Postgres and compares `sessionVersion` → password change / "sign out everywhere" revokes all sessions instantly | `lib/auth/*` |
| Route protection | Proxy redirect (optimistic) + server-side `requireUser` / `requireApiUser` on every page and API | `proxy.ts`, `lib/auth/session.ts` |
| Authorization | Pure rule set (membership, host-only actions, status, expiry, capacity, chat switch) used by all services; actor is always the session user, never a client-supplied id | `lib/services/permissions.ts` |
| Private rooms | Non-members get **404** (no existence leak); invite codes are 128-bit random and rotatable | `services/rooms.ts` |
| Media permissions | Enforced by the SFU via token grants: only hosts can publish screen share; viewers only mic (revocable live); nobody can publish data or change metadata | `lib/livekit/tokens.ts`, `gateway.ts` |
| Tokens | Generated server-side only, 1 h TTL, scoped to one room; API secret never sent to clients | `/api/livekit/token` |
| Chat integrity | Messages are persisted then broadcast **by the server**; clients ignore data packets with a participant sender (they cannot publish data anyway) | `services/messages.ts`, `hooks/use-server-events.ts` |
| Input validation | Zod on every body/param/query; display text stripped of control & bidi-override characters; ids and invite codes regex-checked | `lib/validation/*` |
| XSS | React escaping only — no `dangerouslySetInnerHTML`; CSP; avatars are preset keys, no user URLs | `next.config.ts` |
| CSRF | SameSite=Lax cookies + Origin / Sec-Fetch-Site check on every non-GET API call; JSON-only bodies | `lib/api/handler.ts` |
| Rate limiting | Postgres fixed windows: login (per email, per IP), sign-up (per IP, per email), room create/join, token issue, chat (8/10 s per user/room + duplicate rejection), host actions, account changes | `lib/rate-limit.ts` |
| Webhooks | LiveKit signature (JWT + body hash) verified; unsigned requests → 401 | `/api/livekit/webhook` |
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
| 3 | Clients could have spoofed chat/room events if data publishing were allowed | Prevented — `canPublishData: false` for everyone; client ignores participant-sent packets |
| 4 | A revoked JWT could still read `/api/auth/session` (Auth.js built-in) | Accepted — it only echoes id/name/email of the same user; every data access path re-validates `sessionVersion` |
| 5 | Login lockout per email (10 / 15 min) can be triggered by an attacker who knows the email | Accepted trade-off vs brute force; window is short |
| 6 | Sign-up reveals whether an email is registered (`EMAIL_TAKEN`) | Accepted for UX; rate-limited per IP and per email |
| 7 | bcrypt only uses the first 72 bytes of a password | Accepted — limit documented; max password length is 128 characters |
| 8 | CSP uses `'unsafe-inline'` for scripts (Next.js inline bootstrap) | Accepted — could move to nonce-based CSP (forces dynamic rendering of every page) |
| 9 | Capacity check + connect is not atomic (two simultaneous joins at 9/10 could both pass) | Mitigated — LiveKit hard cap of 11 participants per room |
| 10 | `npm audit`: 3 "high" advisories, all the same ReDoS in `effect` (GHSA-7589-6fvf-x4pw) reached via `prisma` → `@prisma/config` | Accepted — only the Prisma **CLI** parses its own trusted config with it; no user input reaches that code at runtime. npm's suggested fix downgrades to Prisma 6. Re-check on the next Prisma release |
| 11 | Camera blocked by `Permissions-Policy: camera=()` | Intentional — the product never uses cameras (verified: a camera request from the app origin is denied) |

## Reporting

Security issues should be reported privately to the maintainers rather than in
public issues.
