# Now deck

Now is home: the threads waiting for the operator, one card at a time, in attention order, with
a count. Past the last card is the base card, which counts the working agents and opens the
Working list.

## Sub-features

- `now-order`: questions, approvals, failed, finished unseen, finished seen; newest first in each.
- `now-swipe`: a swipe moves one card; the strip says `N/M` and what the card did. The next card
  is read ahead, so a swipe lands on its reply, never `Loading...`.
- `now-base`: the base card, `End of the deck` or `All clear`, and `N agents working`.
- `now-base-menu`: `Talk to T-3PO` and `Working`.
- `now-working`: the Working list of running threads.

A card's menu (Snooze, Settle, Merge it) is [card.md](card.md).

## How to get to it (user POV)

- Open the app: Now is the first screen.
- Double tap from any screen until it is on top.

## Driving it with verify.ts

Run `bun scripts/verify.ts run now`.

Preconditions:

- Fake scenario `all`: every scripted thread, so 15 or more cards and one working thread.

- **Question first.** Open the app. The glasses show `1/N  asked` over `? web: which migration first`.
- **Approval second.** `down`. The strip reads `2/N  asked for OK` and the card `! api: migrate staging`.
- **Failed third.** Wait 2 s, `down`. The strip reads `3/N  failed` and the card starts with `x `; no page since the swipe said `Loading...`.
- **Back.** `up`. The approval card returns.
- **Base card.** `down` until the end. The glasses show `N waiting`, `End of the deck`, `1 agent working`.
- **Base menu.** `click`. The list is `Talk to T-3PO`, `Working`.
- **Working.** Choose `Working`. The list shows `infra: rotate staging certs` with its age.
- **Back out.** `double_click` twice. The base card returns.
- **Proof.** Shots `01-question-first` to `05-working-list`.

## Gotchas

- Under `all`, threads from the `phrases` scenario fill the failed and finished slots, so assert
  the glyph and strip, not a title, past the first two cards.
- A double tap on Working returns to the base menu, not the base card.
- The count grows while the journey runs (`2/15` becomes `2/16`) as scripted threads stop.
- Under `all`, `streaming` also works for its first 31 s, so the base card can read
  `2 agents working` before it settles on `rotate staging certs` alone.
