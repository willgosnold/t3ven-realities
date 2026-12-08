# Pairing and the phone page

Over the tailnet there is nothing to pair: with no session, the app asks the pocket service beside
T3 (`<origin>/t3ven/v1/session`, `tailnet/session.ts`). Tailscale Serve vouches for the
operator's login, so the service issues a 30-day T3 session for this browser, and the app goes
straight to the deck. Elsewhere, the phone page shows a pairing form, and a code from `t3 pair`
trades for a 30-day session. Either way the phone page becomes the app's settings: server, count of
threads that need the operator, ear, send without confirming, rest, Reset T-3PO, Quick reply
phrases, Forget.

## Sub-features

- `pair-tailnet`: no session and nothing typed; the server logs `session: issued t3ven-<app>-<device>`;
  the deck shows; the phone reads `Connected over your tailnet as <login>`, and the Ear row
  `/ear · Connected over your tailnet`.
- `pair-tailnet-reuse`: a reload keeps the browser's session; the server issues no second one.
- `pair-unpaired`: with no tailnet identity, glasses `Open T3ven on your phone`; phone `Pair with your T3 server`.
- `pair-refused`: a wrong code says `That code didn't work` with `Try again`.
- `pair-ok`: the right code pairs; the phone shows the server and `N threads need you`.
- `pair-deck`: the glasses show Now once paired.
- `phone-settings`: Ear, Send without confirming, Rest after, Count while resting, Reset T-3PO.
- `pair-allow`: a page refused with the operator's login shows on the phone page as
  `<server> refused a page from <origin>. Allow it?`; `Allow it` adds it to tailnet.json and the
  same request then gets a session. The first-day check's table says the same.

## How to get to it (user POV)

- Open pocket at `https://bob.tail3b824a.ts.net/t3ven/pocket.html`, or the app in the Even app,
  with Tailscale on and no session (a fresh browser or install). Without Tailscale, or after
  Forget, the form shows; an address with no code asks over the tailnet again.

## Driving it with verify.ts

    bun scripts/verify.ts run pairing-tailnet pairing-tailnet-glasses pairing refused

Preconditions:

- Fake scenario `finished`, app opened with `?dev=0` so the `.env.local` session stays out.
- `pairing-tailnet` runs pocket on a fresh Chromium profile; `pairing-tailnet-glasses` runs the
  simulator. Both start the fake with `--tailnet you@example.com`, the stand-in for Tailscale
  Serve: its session route sees that login on every request. The fake issues `fake-tailnet-N`.
- `pairing` starts the fake without it, so the session route answers 401, as a request with no
  tailnet identity gets on bob, and the form shows. The fake takes the one code `FAKE-PAIR`.

`pairing-tailnet` (pocket):

- **Nothing typed.** The server logs `session: issued t3ven-pocket-fake-phone (fake-tailnet-1) to you@example.com`; the HUD shows `1/2  done` and `api: fix the oauth ...`. Shots `deck-nothing-typed`, `pocket-nothing-typed`.
- **What it trusts.** Tap `Settings`: `fake T3`, `Connected over your tailnet as you@example.com`, and the Ear row `.../ear · Connected over your tailnet`. Shot `phone-tailnet`.
- **Reuse.** `Back to the HUD`, reload: the deck again, and in 3 s the server logs no second `session: issued`.

`pairing-tailnet-glasses` (simulator): the server logs `session: issued t3ven-glasses-fake-phone ...`, the glasses show the deck, the phone page reads `Connected over your tailnet as you@example.com`.

`refused` (pocket): the fake's tailnet.json is a temp file of its own, never `~/.config/t3ven`.

- **Refused.** The journey asks `/t3ven/v1/session?for=glasses` with `Origin: https://even.example`: 401, and the server logs `session: refused a page from https://even.example`.
- **Shown.** Reload (the operator opening pocket), tap `Settings`: `fake T3 refused a page from https://even.example. Allow it?` over `1 time, last at ..., asking to pair.` Shot `pocket-refused`.
- **Allowed.** Tap `Allow it`: the server logs `tailnet: allowed https://even.example`, and the line leaves. Shot `pocket-allowed`.
- **Passes.** The same request gets a session: `session: issued t3ven-glasses-fake-phone`.

`pairing` (simulator, the fallback):

- **Unpaired.** The glasses read `Open T3ven on your phone`; the phone reads `Pair with your T3 server`.
- **Wrong code.** Fill `Server address` with the fake's origin and `Pairing code` with `WRONG-CODE`, tap `Pair`. The server logs `pair refused`; the phone reads `That code didn't work`.
- **Try again.** Tap `Try again`. The form returns.
- **Pair.** Fill the fields again with `FAKE-PAIR`, tap `Pair`. The server logs `pair accepted`; the phone shows `fake T3`, `2 threads need you`, and Settings.
- **Deck.** The glasses show `1/2  done` and `api: fix the oauth ...`.
- **Proof.** Shots `01-glasses-unpaired` to `05-glasses-paired-deck`; the phone shots show the form, the refusal and the paired page.

## Gotchas

- Without `?dev=0` the `.env.local` dev session (or the fake's, under `--fake`) is used, and
  neither the claim nor the form ever shows.
- In development the app claims at `VITE_T3_ORIGIN`; against bob's T3 on `http://100.81.1.81:3773`
  that is T3 itself, which answers 404, so a live dev run never mints a session.
- The phone's Ear row on the fake says `This build can't reach 127.0.0.1:...`: the fake's origin
  is not in `app.json`. It shows on every fake run.
- The real check of the tailnet key is not a journey: it needs Tailscale Serve on bob. Its record
  is `docs/shots/tailnet/serve-check.md`. Sessions issued while testing carry a `t3ven-test-` label
  and are revoked after.
- The phone page shot shows the server's host; never shoot it on the real server with a token in a field.
- `Forget` and `Reset T-3PO` ask for a second tap within 4 s. Neither is in these journeys.
- Whether the Even app's page counts as the operator's own is unverified (`docs/ASSUMPTIONS.md`).
