# A card and its menu

A card shows one stopped thread: its glyph, project and title, how long ago, a facts line about
its PR, and the outcome. A tap opens the card's menu, whose rows follow from the facts.

## Sub-features

- `card-facts`: `PR #31 checks fail  +8 -412  9 files` under the title; no PR, no line.
- `card-fix`: `Fix the checks` leads the menu when the PR's checks fail.
- `card-merge`: `Merge it` leads when the PR is open and green, and sends those words.
- `card-snooze`: `Snooze` offers `1 hour`, `3 hours`, `Tomorrow`, and the card leaves.
- `card-settle`: `Settle` takes the card away and shows the next, or `All clear`.
- `card-next`: `Send "<reply>"` rows lead, up to three, when the agent's reply to the glasses
  ended with `NEXT:` lines: on a failed card, a card that asks in prose and a finished one.
- `card-suggestion`: `Send "<suggestion>"` follows them when T3 Code suggests a next message
  that does not say what an offered reply says. Five reply rows at most, the facts' rows last.
- `card-cold-start`: a wake that cold starts on the menu, or on Quick reply, reads the reply and
  shows the agent's rows again.
- `card-undo`: T-3PO's card leads with `Undo` while its launch works ([T-3PO](t3po.md)); an
  approval's card has no `Snooze`.

## How to get to it (user POV)

- On Now, swipe to the card and tap it.

## Driving it with verify.ts

Run `bun scripts/verify.ts run card` for the facts, snooze and settle, and
`bun scripts/verify.ts run next` for the agent's replies.

Preconditions:

- Fake scenario `facts`: a seen thread with PR #31 failing and a seen thread with PR #12 green.

- **Facts.** Open the app. Card `1/2  done` shows `+ web: drop the legacy invoice page` and `PR #31 checks fail  +8 -412  9 files`.
- **Red menu.** `click`. The list is `Fix the checks`, `Open`, `Talk`, `Snooze`, `Settle`.
- **Snooze.** Choose `Snooze`, then `1 hour`. The server logs `thread.snooze on drop the legacy invoice page: "<until>"`, an ISO time the journey checks is an hour from the tap, within a minute. A page says `Snoozed`.
- **The card left.** Now shows `1/1  done` with `PR #12 checks pass  +120 -30  4 files`: the count fell from 2 to 1 (shot `04-snoozed-next-card`), and after the last card is settled the base card says `All clear` (shot `07`).
- **Green menu.** `click`. The list starts `Merge it`, `Open`.
- **Merge it.** Choose `Merge it`. The server logs `message.dispatch on add retry to the webhook sender: "Merge it`, the strip says `Sent`, then `Started`.
- **Merged.** When the fake's merge run ends, the operator is on `End of the deck`; `up`: the card reads `PR #12 merged` over `PR merged.`.
- **Settle.** `click`, choose `Settle`. The server logs `thread.settle on add retry to the webhook sender` and the base card says `All clear`.
- **Proof.** Shots `01-red-card-facts` to `07-settled-all-clear`.

Journey `next`, fake scenario `next`: three seen threads whose replies end in `NEXT:` lines.

- **Failed.** Card `1/3  failed` shows `x infra: bump node to 24 in ci`, the error, then `Install failed on node 24`. `click`: `Send "Retry after bumping sharp and canvas"`, `Send "Skip the node bump"`, `Open`, `Talk`, `Snooze`, `Settle`.
- **Asks in prose.** `double_click`, `down`. Card `2/3  done`, `web: tidy the billing migrations`, `Squash or keep separate?`. `click`: `Send "Squash them into one"`, `Send "Keep them separate"`, `Open`.
- **Sent.** Choose `Send "Keep them separate"`. The server logs `message.dispatch on tidy the billing migrations: "Keep them separate` with the HUD suffix, and the strip says `Sent`.
- **Finished, beside T3 Code's suggestion.** `click` on `api: add rate limit to the public api`: `Send "Commit and push it"`, `Send "Add a test for the burst case"`, `Send "commit this"`, `Open`.
- **Cold start on the menu.** `j.reload()`: the menu comes back with the same four rows, though Now's first card is the failed one. Shot `06-done-menu-after-cold-start`.
- **Quick reply.** Choose `Open` (`Rate limit added`), `click`, `Quick reply`: `"Commit and push it"`, `"Add a test for the burst case"`, `"commit this"`, `Continue`, `Run the tests` (`Commit it` repeats `commit this`, so it is left out). Shot `07-done-quick-reply`.
- **Cold start on Quick reply.** `j.reload()`: the same five rows. Shot `08-quick-reply-after-cold-start`.
- **Proof.** Shots `01-failed-card` to `08-quick-reply-after-cold-start`. At `41662d5` the journey failed at the first cold start, with only `Send "commit this"` left.

## Gotchas

- Only `1 hour` is driven. `3 hours` and `Tomorrow` are shown in shot `03`, not proven, and
  nothing waits for a snoozed card to come back.
- The red card is already first, so the journey never swipes to it.

- After words are sent from a card's menu the operator lands back on Now at the same position,
  which is the base card once that card leaves. When the thread stops again its card returns
  ahead of the operator: press `up`.
- `Sent` and `Started` each last 3 s and can both paint within 100 ms. Use `j.saw`, not `j.see`.
- The suggestion row is not in journey `card`. Scenario `suggestion` has `commit this` and a long
  suggestion that opens the voice confirm page instead of sending (`docs/GAUNTLET.md`); `next`
  shows it after the agent's replies.
- A real failed run rarely has a `NEXT:` block: when the provider dies mid-turn the agent writes
  no closing reply. The fake's failed card writes one and then fails, to drive the rows. A turn
  that ends by reporting a failure is `completed` in T3, so it is a `+` card with the rows.
