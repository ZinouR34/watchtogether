# Run the WatchTogether server on your PC (until you have a VPS)

Your Windows PC runs the whole server — the app and API, the database, sign-in, live
updates, the voice / screen-share server, HTTPS and hourly backups — with Docker
Desktop. Friends install the WatchTogether app; it connects to your PC through a free
**DuckDNS** address, `https://<name>.duckdns.org`. When you get a VPS, you move the server
and point that same address at the VPS: friends keep the app they have.

```
 Friend's WatchTogether app
   │ https://<name>.duckdns.org        wss://live.<name>.duckdns.org     voice + video
   ▼ (TCP 443)                          (TCP 443)                        UDP 7892 / TCP 7891
 ┌─ your router: forwards 80, 443, 7891/tcp, 7892/udp to this PC ───────────────────────┐
 │ ┌─ your PC: Docker Desktop, compose project "watchtogether-home" ──────────────────┐ │
 │ │ Caddy (HTTPS, Let's Encrypt) ─▶ app (Next.js) ─▶ PostgreSQL ─▶ backup (hourly)   │ │
 │ │                              └▶ media server (voice + screen share)              │ │
 │ │ duckdns: tells DuckDNS your current home IP every 5 minutes                      │ │
 │ └──────────────────────────────────────────────────────────────────────────────────┘ │
 └──────────────────────────────────────────────────────────────────────────────────────┘
 D:\WatchTogether-Server\.env       settings + secrets       D:\WatchTogether-Server\backups
```

It is the same stack as the Oracle server ([`deploy/oracle/`](../deploy/oracle/)), plus
[`deploy/home/`](../deploy/home/): a compose override (DuckDNS updater, own image names,
media ports 7891/7892 so the development media server on 7881/7882 keeps working) and
`wt-server.ps1`, which runs everything (`npm run server:*`).

## What you need

- **Docker Desktop** (already installed for development).
- **Your router's admin page** (usually `http://192.168.1.254` or `http://192.168.1.1`,
  the password is often on a sticker under the router) to forward ports.
- **A public IPv4 address.** Some internet providers share one address between many
  customers ("CGNAT"); then nothing from the internet can reach your PC. Check: the
  router's status page shows its *WAN / internet IP*; `npm run server:status` shows the
  IP the internet sees. **Same address = fine.** If the router's starts with `10.`,
  `100.64`–`100.127`, `172.16`–`172.31` or `192.168.`, ask your provider for a public IP.
- **Your PC on** while friends use the app: Windows Settings → System → Power → *Screen,
  sleep* → "When plugged in, put my device to sleep after" **Never**.

## 1. Get a free DuckDNS name

1. Open [duckdns.org](https://www.duckdns.org) and sign in (GitHub, Google, …).
2. Under *sub domain* type a name (e.g. `zwatch`) and click **add domain**.
3. Keep the page open: you need the **token** shown at the top (a secret, like a password).

Your app will be `https://zwatch.duckdns.org`, and voice/video signalling
`live.zwatch.duckdns.org` (DuckDNS answers for every name under yours).

## 2. Create the server settings (once)

```powershell
npm run server:setup
```

It asks for the name, the token (hidden while you paste) and an email for Let's Encrypt,
checks the name with DuckDNS, generates all secrets and writes
`D:\WatchTogether-Server\.env` (readable by your Windows account only). **Copy that file
into your password manager**: without it, backups can't be restored and the server can't
be moved.

## 3. Forward the ports in your router

1. **Give this PC a fixed address** on your home network: in the router, find *DHCP* →
   *static lease / address reservation* and reserve the address `server:setup` printed
   (e.g. `192.168.1.115`, the Ethernet one). Otherwise the router may give the PC another
   address tomorrow and forwarding stops working. Some provider routers lock this page for the
   customer login (the Nokia G-240W-F does: its *Static DHCP Entry* fields are greyed out).
   Routers usually give the same PC the same address again anyway; if `npm run server:status`
   ever shows a different one, change the four forwarding rules to it.
2. **Port forwarding** (also called *NAT*, *virtual server* or *port mapping*): add four
   rules to that address:

   | Protocol | External port | Internal port | For |
   |---|---|---|---|
   | TCP | 80 | 80 | HTTPS certificate (Let's Encrypt) |
   | TCP | 443 | 443 | the app + voice signalling |
   | TCP | 7891 | 7891 | voice/video when UDP is blocked |
   | UDP | 7892 | 7892 | voice/video |

Windows Firewall needs nothing: Docker Desktop is already allowed. Nothing else is
reachable from the internet — the database and the media server's control API stay
inside Docker.

## 4. Start it

```powershell
npm run server:start      # first time: builds everything, ~5-10 minutes
npm run server:status     # every check should say OK
```

Then the real test: on a **phone using mobile data** (Wi-Fi off), open
`https://<name>.duckdns.org` — you should see the WatchTogether sign-in page.

## 5. The desktop app

Set the address in [`desktop/src/main/config.ts`](../desktop/src/main/config.ts):

```ts
export const PRODUCTION_SERVER_URL = "https://zwatch.duckdns.org";
```

- **You:** `npm run desktop:shortcut` (the normal "WatchTogether" icon) and
  `npm run server:shortcut` — a **"WatchTogether Server"** icon on the Desktop that starts
  Docker Desktop and the server, then opens the app.
- **Friends:** `npm run desktop:zip` builds a portable
  `desktop/release/WatchTogether-<version>-win.zip` (~150 MB; works on this PC). They unzip it and run
  `WatchTogether.exe`. It isn't code-signed, so Windows shows "Windows protected your PC" →
  *More info* → *Run anyway*; on PCs with Smart App Control on, it won't start at all (see
  [Desktop › Packaging](DESKTOP.md#packaging)).

## Every day

| What | How |
|---|---|
| Start the server (and the app) | double-click **WatchTogether Server**, or `npm run server:start` |
| Stop it | `npm run server:stop` — friends see "Can't connect" and the app retries by itself |
| Is it OK? | `npm run server:status` |
| Logs | `npm run server:logs` (one part: `npm run server:logs -- media`, `app`, `caddy`, `duckdns`) |
| Backup now | `npm run server:backup` |
| Put your latest code live | `npm run server:update` (backup → rebuild → restart) |

The server keeps running while the PC is on and Docker Desktop is open. After restarting
the PC, double-click **WatchTogether Server** again — or tick *Start Docker Desktop when you
sign in* in Docker Desktop's settings: a server that was running when the PC shut down then
comes back by itself. Code changes you make in this folder do **not**
go live until `npm run server:update`.

**Your home IP changes from time to time.** The `duckdns` container updates the address
within 5 minutes, and the media server checks its public IP every 5 minutes and restarts
itself with the new one. Friends in a voice channel at that moment are disconnected and
reconnect.

## Where the data is

| What | Where |
|---|---|
| Settings + secrets | `D:\WatchTogether-Server\.env` |
| Database backups (hourly 48 h, daily 30 days) | `D:\WatchTogether-Server\backups` |
| Database, HTTPS certificates | Docker volumes `watchtogether-home_*`, inside Docker Desktop's disk |

Docker Desktop keeps its disk on C: by default. To move it (and so the database) to D::
Docker Desktop → Settings → Resources → Advanced → *Disk image location* → `D:\Docker` →
Apply & restart. Backups on the same PC don't protect against a dead disk: copy
`D:\WatchTogether-Server` to a USB stick or cloud drive now and then.

## Security

- Open to the internet: Caddy (80/443, HTTPS only) and the media ports. The app has sign-in
  rate limits and revocable sessions ([Security](SECURITY.md)); the database is not reachable.
- Docker Desktop on Windows hides visitors' IP addresses (every request seems to come from
  `172.17.0.1`), so the home server turns the **per-IP** limits off (`TRUST_PROXY=false`):
  otherwise all friends together would share one limit (10 sign-ups an hour, and anyone could
  lock everyone out with wrong passwords). Per-account limits stay on (10 login attempts per
  account per 15 minutes, message/invite limits). On a VPS, per-IP limits work again.
- Anyone who knows your DuckDNS name can find your home IP address. Share the name only
  with friends.
- Keep Windows and Docker Desktop updated; `npm run server:update` after pulling fixes.

## Moving to a VPS later

1. On the VPS, follow [ORACLE.md](ORACLE.md) up to step 5, but **instead of `init-env.sh`**
   copy your `D:\WatchTogether-Server\.env` to `deploy/oracle/.env` (same secrets = everyone
   stays signed in) and set `BACKUP_DIR=./backups`.
2. `npm run server:backup`, copy the newest file from `D:\WatchTogether-Server\backups\hourly`
   to the VPS and restore it there (ORACLE.md step 7).
3. On duckdns.org, put the VPS IP in your domain's *current ip* field and click
   *update ip*; `npm run server:stop` at home (otherwise the home updater puts your home IP back).
4. Friends' apps keep working: the address didn't change.

## Troubleshooting

| Problem | Likely cause |
|---|---|
| `server:status`: no valid HTTPS certificate | TCP 80/443 not forwarded to this PC, wrong PC address in the router, or CGNAT. `npm run server:logs -- caddy` shows Let's Encrypt's error. |
| `server:status`: the name points at another IP | The `duckdns` container is fixing it (5 min); `npm run server:logs -- duckdns` shows "KO" if the token or name is wrong. |
| Friends sign in, but voice connects without sound / screen shares stay black | UDP 7892 / TCP 7891 not forwarded. |
| Works from a phone on mobile data, not from your own PC | Your router has no "NAT loopback": it can't connect to its own public address from inside. Look for *NAT loopback / hairpin* in its settings. |
| `npm run server:start` says Docker Desktop did not start | Open Docker Desktop yourself, wait for *Engine running*, run it again. |
