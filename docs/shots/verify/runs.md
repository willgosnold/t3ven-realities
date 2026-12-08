# verify-t3ven, first runs

Every journey in `scripts/journeys/`, run once on the final code with
`bun scripts/verify.ts run all`, on bob, simulator 0.9.5, against the fake T3.

| Journey | Result | Time | Feature |
|---|---|---|---|
| actions | pass | 49 s | Actions, Quick reply, learned phrases on the glasses and the phone |
| card | pass | 29 s | PR facts line, Fix the checks, Snooze 1 hour (until checked), Merge it, Settle |
| decide | pass | 35 s | Answer a question from its choices, then Allow an approval |
| notify | pass | 33 s | The notifier's card for the Even app's poll, the widget, the acknowledgement |
| now | pass | 44 s | Deck order, swipes, base card, base menu, Working |
| pairing | pass | 14 s | Unpaired, a refused code, Try again, paired, the deck arrives |
| reply | pass | 33 s | A reply outcome first, then page 2 |
| rest | pass | 64 s | Rest after 10 s from the phone, dark, a peek, a tap opens its card |
| t3po | pass | 39 s | Talk to T-3PO by voice: made in No project, pinned, sent, its card |
| t3po-undo | pass | 43 s | T-3PO's Undo row, then Undoing, stop, archive, Undone |
| thread | pass | 37 s | Live ticker, Actions while working, Interrupt |
| voice | pass | 40 s | Hold, partial words, release, confirm, steer a running turn |

`scripts/pocket-proof.sh` (pocket's own harness) ran after them and exited 0. It rewrote three
committed pocket shots, which were restored.

The Undo run's transcript, gesture by gesture: [`t3po-undo-transcript.txt`](t3po-undo-transcript.txt).

## The cold read

One fresh agent got only the skill's path and "prove that the operator can snooze a card and
that it leaves the deck". It passed with `bun scripts/verify.ts run card` and opened every shot.
It reported eleven gaps. Fixed: the snooze-until time is now checked (it was only logged); the
map says `3 hours` and `Tomorrow` are not driven; it names the shot that proves the card left;
`now.md` links to the card menu; the run table always prints its header; the skill explains
doctor's marks, the transcript's marks, run times, reruns replacing evidence, and when `down`
is needed.

## Learned on the way

- Bridge storage does not survive a simulator restart (its data dir holds only salts), so each
  journey starts with no saved screen and no phrases.
- The firmware resets a list's selection to row one on every rebuild and never tells the app.
- `streaming` ends about 31 s after the fake boots, before the simulator is ready; journeys that
  need it running use `--speed`.
- A never-visited thread peeks without `+`, as T3 counts it seen.
- `docs/SPECS.md` shows the steered line as `you:`; the ticker writes `You:`.

## Not proven here

The fake stands in for T3 and the simulator for the G2. Nothing here settles the rows of
`docs/ASSUMPTIONS.md`, the real T-3PO's choices (`scripts/t3po-check.ts`), or ntfy delivery.
