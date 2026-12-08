# Connecting your glasses to T3

The app reaches T3 over your tailnet at `https://bob.tail3b824a.ts.net`, where Tailscale Serve on
bob forwards to T3 on port 3773 with a real certificate. No token ships in the app. Over the
tailnet you pair nothing: the pocket service on bob vouches for your login and hands the page a
30-day session, and a fresh one when it runs out (`tailnet/session.ts`). Elsewhere you pair once
from the phone with a code, and the session lasts 30 days. First-time setup is steps 8 to 11 of
[GO-LIVE.md](GO-LIVE.md).

To try a change without packaging, scan `bunx evenhub qr --url "http://100.81.1.81:5173/?dev=0"`
from the Even Hub tab while `bun run dev` runs on bob. Without `?dev=0`, a dev server connects
with the `.env.local` token instead of asking you to pair. A QR session dies when the phone locks
and never gets notifications.

## Later

- A session from the tailnet is swapped for a fresh one when the page opens in its last three
  days, and when it dies. You never see these steps for it.
- Three days before the 30 days of a code's session run out, the page asks you to pair again. The glasses stay
  connected while you do.
- If the session dies early (revoked, or the server reset), the page and the glasses both say
  "Pair again".
- Forget on the phone drops the session from the phone only. The page then shows the
  `t3 auth session revoke <id>` command that ends the session on bob as well.
- The ear setting survives Forget and a new pairing. An ear address under an origin that
  `app.json` does not list gets a warning, because a packaged build cannot reach it.
- When the phone wakes, or the glasses app comes back to the front, the app checks its socket at
  once. A live socket answers a ping within 2 seconds. A dead socket is replaced.
- When the page restarts from cold, the app reopens the screen you were on, unless its thread or
  question is gone.

## Why this address

- The Even app blocks every origin not listed in `app.json`, takes full origins only, and
  supports no wildcards. A tailnet name and IP are stable, so both are listed.
- Even's docs say HTTPS in production and treat plain `http://` as a LAN-dev convenience.
  Tailscale Serve gives HTTPS with no port to open and no public exposure. The ear (`/ear`) and
  the notifier (`/even`) sit on paths under the same name, so one origin covers everything.
- `app.json` also lists `wss://bob.tail3b824a.ts.net`. Even's docs never say whether a socket
  needs its own entry, and an extra entry costs nothing.
- `http://100.81.1.81:3773` is listed as a fallback for dev builds. `t3 pair` prints its link
  with this origin, which is why GO-LIVE has you type the tailnet name instead.
- Another server needs its origin added to `app.json` and a rebuild. The page says so when an
  unlisted address fails.

## Unverified until real hardware

- That the Even app's WebView on Android allows the tailnet HTTPS name, and whether it allows
  plain http to a tailnet IP in a packaged build. The simulator enforces neither.
- Whether the socket works without the `wss://` entry.
- That `setLocalStorage` keeps the session across Even app restarts. The simulator keeps it
  across page reloads only.
- That an `evenhub qr` dev session enforces the `app.json` whitelist at all.
- That the WebView fires `visibilitychange` or `pageshow` when the phone wakes, and whether the
  glasses send `FOREGROUND_ENTER_EVENT` then. The simulator sends it when the system menu opens.
- That bridge storage keeps the screen stack through a cold start. The simulator keeps it
  through a page reload.
