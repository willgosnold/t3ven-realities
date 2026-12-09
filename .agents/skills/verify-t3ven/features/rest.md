# Rest and peek

After a stretch with no input the glasses rest: dark when all is clear, or a small count. A thread
that stops while they rest peeks one line for 5 s. A tap wakes, and during a peek opens that card.

## Sub-features

- `rest-dark`: nothing lit when nothing waits.
- `rest-count`: `N waiting` lit at rest; `Count while resting` on the phone turns it off.
- `rest-peek`: one line for a thread that stops, then rest again.
- `rest-peek-open`: a tap during a peek opens that thread's card on Now.
- `rest-after`: the phone's `Rest after` (10 s, 30 s, 1 min, 5 min, never).

## How to get to it (user POV)

- Leave the glasses alone for `Rest after` (30 s by default).

## Driving it with verify.ts

Run `bun scripts/verify.ts run rest`.

Preconditions:

- Fake scenario `streaming` at speed 2: one working thread that stops about 62 s after boot.

- **Shorter rest.** On the phone page set `Rest after` to `10 s`. No glasses input.
- **Dark.** The glasses page goes empty within 20 s.
- **Peek.** When the thread stops the glasses show one line, `web: refactor billing`, with its machine at the right (`127.0.0.1` on the dev session).
- **Open it.** `click` during the peek. Now shows `1/1  done` and the card's `billing refactored`.
- **Proof.** Shots `01-rest-dark`, `02-peek`, `03-peek-opened-card`; `paints.txt` has the times.

## Gotchas

- The peek has no `+`: the fake's thread was never visited, and T3 counts a never-visited
  finished thread as seen. A visited one peeks `+ web: ...`.
- After the 5 s peek the glasses rest on `1 waiting`, the count.
- Rest is not a screen: the stack under it stays, so a wake lands where the operator was.
- A Thread with a working ticker rests 4 times later, and voice, pairing and the first-day check never rest.
