# Thread

The thread screen shows a working agent's live ticker, and a stopped thread's reply, outcome
first (the turn's digest, or an old reply's `HUD:` block), paged by swipes. A tap opens Actions, or Decision when something is pending.

## Sub-features

- `thread-ticker`: the last activity lines, newest last, updated in place.
- `thread-interrupt`: Actions' `Interrupt` stops a working thread and says `Stopped`.
- `thread-reply`: the digest's lines first when it came ([The digest](digest.md)), else an old
  reply's `HUD:` block, then the reply.
- `thread-pages`: a swipe past the end pages through a long reply.

## How to get to it (user POV)

- From Now: tap a card, then `Open`.
- For a working thread: the base card, `Working`, then the thread.

## Driving it with verify.ts

Run `bun scripts/verify.ts run thread reply`.

Preconditions:

- `thread`: fake scenario `streaming` at speed 3, one thread refactoring eight billing files.
- `reply`: fake scenario `finished`, a seen thread whose reply is a `HUD:` block and a paragraph.

- **Open a working thread.** On the base card `click`, choose `Working`, choose `web: refactor billing`. The strip reads `web: refactor billing  > <elapsed>` and the body lists `Read`, `Edit`, `Run` lines.
- **Ticker moves.** No input. The page changes within 10 s.
- **Actions while working.** `click`. The list is `Talk`, `Interrupt`, `Quick reply`, `Settle`.
- **Interrupt.** Choose `Interrupt`. The server logs `thread.stop on refactor billing` and a page says `Stopped`.
- **Reply, outcome first.** (`reply`) On the card `click`, choose `Open`. The body starts `redirect loop fixed.` / `The callback kept the old state param.`.
- **Page 2.** `down`. The rest of the reply shows (`... looked like a replay.`).
- **Back.** `double_click`. Now shows the card again.
- **Proof.** `thread`: `01-ticker` to `04-interrupted`; `reply`: `01-reply-hud-first`, `02-reply-page-2`.

## Gotchas

- `streaming` runs from the moment the fake boots, and at speed 1 it ends about 31 s later,
  before the simulator is ready. Hence speed 3.
- A thread that ends while it is on screen counts as seen, here and in T3 Code.
