# T-3PO

T-3PO is the concierge thread. Speaking on the base card goes to it. The app finds it or makes
it on first use (in T3's `No project`, tagged and pinned), sends the words, and its reply comes
back as a card. Its card offers `Undo` while a thread it launched still works.

## Sub-features

- `t3po-talk`: `Talk to T-3PO` on the base card's menu, and a hold on the base card.
- `t3po-create`: the first use launches `T-3PO` in `No project`, tags it and pins it.
- `t3po-send`: the words go to T-3PO after a tap; they never send themselves.
- `t3po-card`: its reply is a card on Now, named `T-3PO` without a project.
- `t3po-undo`: `Undo` leads its card's menu while its launch still works; a tap stops and archives it.

## How to get to it (user POV)

- On the base card, tap and choose `Talk to T-3PO`, or hold.

## Driving it with verify.ts

Run `bun scripts/verify.ts run t3po t3po-undo`.

Preconditions:

- Fake scenario `working`, so Now is the base card. No T-3PO exists yet.
- The ear and the mic feeder, which the journeys start.

- **Talk.** Base card `click`, choose `Talk to T-3PO`. The strip reads `-> T-3PO`.
- **Speak.** The journey plays `ear/fixtures/new-thread-oauth.wav`. The page reads `Tap sends. Double tap cancels.`.
- **Send.** `click`. The server logs `launch T-3PO in proj-scratch`, `thread.pin on T-3PO`, and `message.dispatch on T-3PO: "Start a new thread ...`.
- **It launches.** The fake's T-3PO logs `launch fix the oauth redirect in proj-web by T-3PO`, as its `t3_thread_launch` would.
- **Its card.** `double_click`. Now shows `1/1  done` and `T-3PO` with `Started: fix the oauth redirect` / `in web`.
- **Undo row.** (`t3po-undo`) Tap T-3PO's card. The menu is `Undo`, `Open`, `Talk`, `Snooze`, `Settle`.
- **Undo.** Choose `Undo`. A page says `Undoing`, the server logs `thread.stop` and `thread.archive on fix the oauth redirect`, then `Undone`.
- **Proof.** `t3po`: `01-confirm-to-t3po`, `02-t3po-card`; `t3po-undo`: `01-undo-row`, `02-undone`.

## Gotchas

- The fake's T-3PO launches only when the words contain "new thread" or "start". Its child's
  `/transcript` stamps `senderThreadId` with T-3PO's id, which the undo driver checks before
  touching a thread.
- What the real T-3PO does with the words (pick a project, launch, relay, undo by voice) is the
  model's work, checked live by `scripts/t3po-check.ts` (`docs/T3PO.md`), not here.
- Words to T-3PO always wait for a tap, even with `Send without confirming` on.
