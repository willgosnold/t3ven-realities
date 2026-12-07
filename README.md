# t3ven-realities

An Even Realities G2 HUD cockpit for a running T3 Code server. The glasses list your
T3 threads by attention (approval, question, running, failed), a tap shows a thread's
latest reply, and a pending tool approval can be allowed or denied from the ring.

Direction and rules: `docs/VISION.md` and `AGENTS.md`.

Layout: `src/t3/client.ts` is the only network code, `src/hud/model.ts` is pure
(state, render, input), `src/main.ts` wires them to the Even Hub SDK.

## Setup

    bun install
    scripts/dev-env.sh        # writes .env.local: server origin + a fresh 30d token
    bun scripts/sim.ts up     # vite + Even Hub simulator on free ports (see AGENTS.md)

Checks: `bun run typecheck`, `bun test`, `bun run build`, and
`bun scripts/smoke.ts` (prints the live thread list, no simulator needed).
`bun scripts/demo.ts launch question` starts a demo thread that asks a question; `cleanup` archives them all.

## Sideload to the phone

1. The T3 server must be reachable from the phone (`t3 up`, tailscale, or LAN), and its
   origin must be in the `network.whitelist` in `app.json`.
2. Set `VITE_T3_ORIGIN` in `.env.local` to that origin (the token stays the same).
3. `bun run dev`, then `bunx evenhub qr --url http://<lan-ip>:5173` and scan it in the Even app.

`.env.local` holds a bearer token and is gitignored. `bun run build` inlines it into
`dist/`, so never publish a build made with a real token.

## Controls

List: tap a thread, 2x tap exits. Thread: tap approves when one is pending, 2x goes back.
Approve: Allow / Allow for session / Deny, 2x goes back.

## Out of scope

Voice (T3 has no server-side STT), answering questions, launching threads from the HUD,
scrolling long replies, archived or settled threads, and non-ASCII text.
