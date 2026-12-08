# t3ven-realities

Your T3 Code agents on Even Realities G2 glasses, driven from the R1 ring. Built for one operator
who runs agents in full access and wants to stay in the loop away from the keyboard.

- **Now.** One card per thread that needs you: a question, a failure, or a finished run you have
  not seen, with its outcome in four lines. Swipe through them; tap for Answer, Open, Talk,
  Snooze or Settle.
- **Talk.** Hold and speak. On a thread the words steer the running turn; on a question they
  answer it; on Now they go to T-3PO, the concierge thread that starts new work in the right
  project. Speech-to-text runs on your own machine (the ear).
- **Notifications.** A small notifier tells the glasses when a thread finishes, fails or asks,
  even with the app closed. This last part is still to be proven on hardware.

![A question card on Now](docs/shots/deck/01-first-card.png)
![A spoken steer landing in a working thread](docs/shots/voice/27-live-steered.png)

The phone page pairs with your T3 server and holds the settings. No token is ever built in.

## Put it on your glasses

[docs/GO-LIVE.md](docs/GO-LIVE.md): fifteen steps from this repo to your first spoken steer.

## Run it in the simulator

    bun install --ignore-scripts
    scripts/dev-env.sh                      # .env.local: T3 origin, a dev token, a demo project
    bun scripts/sim.ts up                   # vite and the Even Hub simulator, on free ports
    bun scripts/sim.ts up --fake question   # or against a fake T3, no real threads
    bun scripts/demo.ts launch question     # a demo thread that asks a question
    bun scripts/sim.ts input click          # up down click double_click long_press
    bun scripts/sim.ts shot /tmp/glasses.png
    bun scripts/sim.ts down
    bun scripts/demo.ts cleanup

The dev build shows only this checkout's demo threads. Checks, as CI runs them:
`bun run typecheck && bun test && bun run build && bun scripts/check-build.ts`.

## Docs

| Read | For |
|---|---|
| [AGENTS.md](AGENTS.md) | Working on the repo: rules, fences, Even Hub and T3 facts |
| [docs/VISION.md](docs/VISION.md) | What ships and why; the gesture grammar |
| [docs/SPECS.md](docs/SPECS.md) | What each screen shows and does |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | The loop, the screens, the drivers |
| [docs/GO-LIVE.md](docs/GO-LIVE.md) | Packaging, services on the T3 machine, installing, hardware checks |
| [docs/CONNECTING.md](docs/CONNECTING.md) | Pairing after day one, and what is unverified |
| [docs/EAR.md](docs/EAR.md) | The speech-to-text service and its numbers |
| [docs/T3PO.md](docs/T3PO.md) | The concierge thread |
| [docs/DIGEST.md](docs/DIGEST.md) | The digest service, T3 Code's suggestion, and the runs behind both |
| [docs/T3-DATA.md](docs/T3-DATA.md) | What the app reads from T3 |
| `docs/research/`, `docs/labs/` | Notifications, suggestions, G2 gotchas, the canvas lab |
