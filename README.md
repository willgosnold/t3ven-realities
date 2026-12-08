# t3ven-realities

An Even Realities G2 HUD cockpit for a running T3 Code server. The glasses list your
T3 threads by attention (approval, question, running, failed), a tap shows a thread's
latest reply, and a pending tool approval can be allowed or denied from the ring.

Direction and rules: `docs/VISION.md` and `AGENTS.md`.

Layout: `src/t3/client.ts` is the only network code. `src/hud/` is the pure loop. `src/phone/`
and `src/config/` are the phone page and pairing. `src/app/` wires them to the Even Hub SDK. See
`docs/ARCHITECTURE.md`.

## Setup

    bun install
    scripts/dev-env.sh        # writes .env.local: server origin, a 30-day dev token, demo project
    bun scripts/sim.ts up     # vite + Even Hub simulator on free ports (see AGENTS.md)

Checks: `bun run typecheck`, `bun test`, `bun run build`, `bun scripts/check-build.ts` (fails
when a production build carries the dev token, origin or title filter), and
`bun scripts/smoke.ts` (prints the live thread list, no simulator needed).
`bun scripts/demo.ts launch question` starts a demo thread that asks a question; `cleanup` archives them all.

## Install on the phone

The app pairs with T3 from its phone page and stores the session. No build carries a token.
`docs/CONNECTING.md` has the steps.

`.env.local` is for development only. Under `bun run dev`, the app connects with its token until
you pair. Open the page with `?dev=0` to start unpaired.

## Controls

List: tap a thread, 2x tap exits. Thread: tap approves when one is pending, 2x goes back.
Approve: Allow / Allow for session / Deny, 2x goes back.

## Out of scope

Voice (T3 has no server-side STT), answering questions, launching threads from the HUD,
scrolling long replies, archived or settled threads, and non-ASCII text.
