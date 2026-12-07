# Connecting your glasses to T3

The app reaches T3 over your tailnet at `https://bob.tail3b824a.ts.net`. Tailscale Serve on bob
forwards that name to T3 on port 3773 with a real HTTPS certificate. No token ships in the app.
You pair once from the phone, and the session lasts 30 days.

## On the Pixel, once

1. Install Tailscale, sign in to the same tailnet as bob, and leave it on.
2. Check that `https://bob.tail3b824a.ts.net/.well-known/t3/environment` opens in Chrome on the phone.
3. In the Even app, turn on Developer Mode and open the Even Hub tab.
4. Install T3ven: scan `evenhub qr --url http://<bob tailnet IP>:5173` while `bun run dev` runs
   on bob, or sideload the `.ehpk` once one is built.

## Pair

1. On bob, run `t3 pair`. It prints a pairing link, a QR code and a code. Each code works once
   and lasts 5 minutes.
2. Open T3ven on the phone. The glasses say "Open T3ven on your phone to pair."
3. Paste the whole pairing link into the first field and tap Pair. Or type
   `bob.tail3b824a.ts.net` and the 12-character code. The page reads anything `t3 pair` or
   `t3 auth pairing create` prints.
4. The page shows bob, Live, and how many threads need you. The glasses take over.

## Later

- Three days before the 30 days run out, the page asks you to pair again. The glasses stay
  connected while you do.
- If the session dies early (revoked, or the server reset), the page and the glasses both say
  "Pair again".
- Forget on the phone only drops it from the phone. To cut it off on bob, find "T3ven glasses"
  in `t3 auth session list` and run `t3 auth session revoke <id>`.

## Why this address

- The Even app blocks every origin not listed in `app.json`, takes full origins only, and
  supports no wildcards. A tailnet name and IP are stable, so both are listed.
- Even's docs say HTTPS in production and treat plain `http://` as a LAN-dev convenience.
  Tailscale Serve gives HTTPS with no port to open and no public exposure.
- `http://100.81.1.81:3773` is listed as a fallback for dev builds.
- Another server needs its origin added to `app.json` and a rebuild. The page says so when an
  unlisted address fails.

## Unverified until real hardware

- That the Even app's WebView on Android allows the tailnet HTTPS name, and whether it allows
  plain http to a tailnet IP in a packaged build. The simulator enforces neither.
- That `setLocalStorage` keeps the session across Even app restarts. The simulator keeps it
  across page reloads only.
- That an `evenhub qr` dev session enforces the `app.json` whitelist at all.
