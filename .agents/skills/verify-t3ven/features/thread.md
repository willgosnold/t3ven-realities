# Thread

The thread screen shows a working agent's live ticker, and a stopped thread's reply, outcome
first (the turn's digest, or an old reply's `HUD:` block), paged by swipes. Swiping back reads the
conversation before it, an entry at a time, older pages read only as the reader nears them. A tap
opens Actions, or Decision when something is pending.

## Sub-features

- `thread-ticker`: the last activity lines, newest last, updated in place.
- `thread-interrupt`: Actions' `Interrupt` stops a working thread and says `Stopped`.
- `thread-reply`: the digest's lines first when it came ([The digest](digest.md)), else an old
  reply's `HUD:` block, then the reply.
- `thread-pages`: a swipe past the end pages through a long reply.
- `thread-history`: back from the reply or the ticker opens each earlier message (`You:`,
  `From agent:`) and each turn's last reply, its age in the strip; one history page is read when
  the reader comes within two entries of the oldest held, never on opening; `Loading earlier...`,
  a failed read retried by a swipe back at the edge, `Start of thread`, and `Latest` in Actions.

## How to get to it (user POV)

- From Now: tap a card, then `Open`.
- For a working thread: the base card, `Working`, then the thread.

## Driving it with verify.ts

Run `bun scripts/verify.ts run thread reply history history-pocket`.

Preconditions:

- `thread`: fake scenario `streaming` at speed 3, one thread refactoring eight billing files.
- `reply`: fake scenario `finished`, a seen thread whose reply is a `HUD:` block and a paragraph.
- `history`, `history-pocket`: fake scenario `history`. `speed up the ledger export` has nine
  turns hours old; its window holds the last three, `/history` serves six messages a page after
  1.5 s, and the second page fails once. `port the importer` works, two turns behind its ticker.

- **Open a working thread.** On the base card `click`, choose `Working`, choose `web: refactor billing`. The strip reads `web: refactor billing  > <elapsed>` and the body lists `Read`, `Edit`, `Run` lines.
- **Ticker moves.** No input. The page changes within 10 s.
- **Actions while working.** `click`. The list is `Talk`, `Interrupt`, `Quick reply`, `Settle`.
- **Interrupt.** Choose `Interrupt`. The server logs `thread.stop on refactor billing` and a page says `Stopped`.
- **Reply, outcome first.** (`reply`) On the card `click`, choose `Open`. The body starts `redirect loop fixed.` / `The callback kept the old state param.`.
- **Page 2.** `down`. The rest of the reply shows (`... looked like a replay.`).
- **Back.** `double_click`. Now shows the card again.
- **Read back.** (`history`) Open the ledger card. The control: the fake logs no `history page`
  for 2.5 s. `up` shows `You: Summarize...` with `2h`-style age in the strip, `up` `PR 31 opened`,
  `up` `You: Open a PR.` and the fake logs one `history page`.
- **Failed read, then the first message.** Keep swiping `up`: the edge says `Could not load
  earlier messages.`; one more `up` shows `Loading earlier...`, then `Staging export finished` in
  place; `up` shows `From agent: Run the export against staging.`; on to `Start of thread`.
- **Latest.** `click`: the menu leads with `Latest`; choose it and the reply is back.
- **Behind the ticker.** Back on Now, `Working`, `port the importer`: `up` shows `You: Now port the
  CSV parser too.` alone, `up` an older reply, `down` `down` the ticker again.
- **Pocket.** (`history-pocket`) A drag of 190 px steps back three entries at once and reads a page.
- **Proof.** `thread`: `01-ticker` to `04-interrupted`; `reply`: `01-reply-hud-first`, `02-reply-page-2`;
  `history`: `01-latest` to `13-ticker-again`; `history-pocket`: `01-pocket-drag-back` to `03-pocket-latest`.

## Gotchas

- `streaming` runs from the moment the fake boots, and at speed 1 it ends about 31 s later,
  before the simulator is ready. Hence speed 3.
- A thread that ends while it is on screen counts as seen, here and in T3 Code.
- A swipe within 120 ms of a page write is taken for the firmware's and dropped (`settle.ts`), so
  a journey waits 500 ms after a page lands before it swipes again.
- The ticker lists the operator's `You:` lines too; to see the entry, match it as the first body
  line (`^[^\n]*\nYou: ...\n_`).
