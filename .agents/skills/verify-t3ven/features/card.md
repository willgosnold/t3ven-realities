# A card and its menu

A card shows one stopped thread: its glyph, project and title, how long ago, a facts line about
its PR, and the outcome. A tap opens the card's menu, whose rows follow from the facts. The menu
opens on `Answer` or `Open`; the rows that send sit above it as text, under it as a list.

## Sub-features

- `card-facts`: `PR #31 checks fail  +8 -412  9 files` under the title; no PR, no line.
- `card-fix`: `Fix the checks` sits by `Open` when the PR's checks fail.
- `card-merge`: `Merge it` sits by `Open` when the PR is open and green, and sends those words.
- `card-snooze`: `Snooze` offers `1 hour`, `3 hours`, `Tomorrow`, and the card leaves.
- `card-settle`: `Settle` takes the card away and shows the next, or `All clear`.
- `card-suggestion`: `Send "<suggestion>"` leads when T3 Code suggests a next message, and a
  tap sends it as said. The facts' rows follow; five reply rows at most. No row ever comes from an
  agent's `NEXT:` lines, old replies included.
- `card-quiet`: a failed card and one that asks in prose, where T3 Code is silent, still offer
  `Open`, `Talk`, `Snooze`, `Settle` (and `Answer` for a question).
- `card-undo`: T-3PO's card leads with `Undo` while its launch works ([T-3PO](t3po.md)); an
  approval's card has no `Snooze`.

## How to get to it (user POV)

- On Now, swipe to the card and tap it.

## Driving it with verify.ts

Run `bun scripts/verify.ts run card` for the facts, snooze and settle, and
`bun scripts/verify.ts run next` for the rows that send words. The card's outcome lines and the
digest that replaces them are [The digest](digest.md).

Preconditions:

- Fake scenario `facts`: a seen thread with PR #31 failing and a seen thread with PR #12 green.

- **Facts.** Open the app. Card `1/2  done` shows `+ web: drop the legacy invoice page` and `PR #31 checks fail  +8 -412  9 files`.
- **Red menu.** `click`. As text the rows are `Fix the checks`, `Open`, `Talk`, `Snooze`, `Settle`, the cursor on `Open`; as a list `Open` comes first, then `Fix the checks`.
- **Snooze.** Choose `Snooze`, then `1 hour`. The server logs `thread.snooze on drop the legacy invoice page: "<until>"`, an ISO time the journey checks is an hour from the tap, within a minute. A page says `Snoozed`.
- **The card left.** Now shows `1/1  done` with `PR #12 checks pass  +120 -30  4 files`: the count fell from 2 to 1 (shot `04-snoozed-next-card`), and after the last card is settled the base card says `All clear` (shot `07`).
- **Green menu.** `click`. `Merge it` and `Open`, in either order by path.
- **Merge it.** Choose `Merge it`. The server logs `message.dispatch on add retry to the webhook sender: "Merge it`, the strip says `Sent`, then `Started`.
- **Merged.** When the fake's merge run ends, the operator is on `End of the deck`; `up`: the card reads `PR #12 merged` over `PR merged.`.
- **Settle.** `click`, choose `Settle`. The server logs `thread.settle on add retry to the webhook sender` and the base card says `All clear`.
- **Proof.** Shots `01-red-card-facts` to `07-settled-all-clear`.

Journey `next`, fake scenario `next`: three seen threads whose replies are plain prose, as agents
write now; T3 Code suggests `commit this` for the finished one only.

- **Failed.** Card `1/3  failed`, `x infra: bump node to 24 in ci`, `Install failed on node 24`. `click`: `Open`, `Talk`, `Snooze`, `Settle`. Shot `failed-menu`.
- **Asks in prose.** `double_click`, `down`. Card `2/3  done`, `web: tidy the billing migrations`, `Squash them into one, or keep them separate?`. `click`: `Open`, `Talk`, ...
- **Finished.** `double_click`, `down`, `click` on `api: add rate limit to the public api`: `Send "commit this"` and `Open` (the cursor on `Open`; as a list `Open` first). Shot `done-menu`.
- **Quick reply.** Choose `Open`, `click`, `Quick reply`: `"commit this"`, `Continue`, `Run the tests`. Shot `done-quick-reply`.
- **Sent as said.** Choose `"commit this"`. The server logs `message.dispatch on add rate limit to the public api: "commit this"` and nothing after the words.

## Gotchas

- Only `1 hour` is driven. `3 hours` and `Tomorrow` are shown in shot `03`, not proven, and
  nothing waits for a snoozed card to come back.
- The red card is already first, so the journey never swipes to it.

- After words are sent from a card's menu the operator lands back on Now at the same position,
  which is the base card once that card leaves. When the thread stops again its card returns
  ahead of the operator: press `up`.
- `Sent` and `Started` each last 3 s and can both paint within 100 ms. Use `j.saw`, not `j.see`.
- The suggestion row is not in journey `card`. Scenario `suggestion` has `commit this` and a long
  suggestion that opens the voice confirm page instead of sending (`docs/GAUNTLET.md`).
- T3 Code is silent after errors and when the agent ends by asking in prose (`docs/DIGEST.md`),
  so those menus start at `Open` or `Answer`. Words go by `Talk`.
