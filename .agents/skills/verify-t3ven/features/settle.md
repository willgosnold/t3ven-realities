# Swipes settle

Other apps built on the glasses report that one long swipe can send several scroll events, that a
page write can make the firmware send a scroll, and that a hold's release can also arrive as a
click (`docs/research/g2-gotchas.md`, What other apps guard against). Every gesture from the
glasses or pocket settles (`src/surface/settle.ts`) before the loop sees it. The phantom and the
release click are the firmware's, so those two drops run on the glasses always and in pocket only
while `Repeat swipes` is on (`Surface.firmware`): pocket never loses a real swipe to them. With the G2's
starting answers a burst moves a text menu's cursor one row. With `A long swipe moves further`
on, each event is a row, so a long swipe moves further if the glasses send more for it. With
`Swipes go the way Even says` off, the app turns its swipes round.

## Sub-features

- `settle-burst`: scrolls the same way, each within 300 ms of the one before, are one swipe.
- `settle-steps`: `swipeSteps` on makes every event of a burst a step.
- `settle-way`: `swipeNext` off swaps the two scroll events before the loop.
- `settle-phantom`: a scroll that starts a swipe within 120 ms of a page write is dropped.
- `settle-release-click`: a click within 500 ms of a hold's release is dropped, once (unit tests only).
- `pocket-bursts`: pocket's Simulate > Repeat swipes: three events 80 ms apart per swipe step,
  and a scroll (event 1) 30 ms after each page lands.

## How to get to it (user POV)

- Open a card's menu on Now and swipe. The phone page's Hardware card holds both switches.
- In pocket: Settings > Simulate > Repeat swipes, and Hardware > A long swipe moves further off.

## Driving it with verify.ts

    bun scripts/verify.ts run settle settle-pocket

Preconditions:

- Fake scenario `all`, `?menus=text&rest=never`.

`settle` (simulator):

- **One row.** `click` on `1/N asked`: `Answer`, `Talk`, `Snooze`, `Settle`, cursor on `Answer`. `j.burst("down", 2, 100)`: cursor on `Talk`. Shot `burst-moves-one-row`.
- **Two rows.** Toggle `A long swipe moves further` on, the same burst: cursor on `Settle`. Shot `burst-moves-two-rows-when-counted`.
- **Turned round.** Toggle it off and `Swipes go the way Even says` off, one `down`: cursor on `Snooze`. Shot `down-turned-round`. Toggle back, `down`: `Settle`.

`settle-pocket`:

- **Settings.** Wait for the deck to settle, go to card 1. `Settings`, toggle `Repeat swipes` on and `A long swipe moves further` off. Shot `simulate-repeat-swipes` (phone).
- **One swipe, one row.** `click`, cursor on `Answer`. `down` (pad `next`): `Talk`. Shot `one-swipe-one-row`. `down`: `Snooze`. `up`: `Talk`. Shot `one-swipe-back-one-row`.

## Gotchas

- `Driver.press` waits 600 ms between inputs, more than the 300 ms window, so a burst needs
  `j.burst`. The simulator delivers each input as one `textEvent`.
- With Repeat swipes on and `A long swipe moves further` on, a swipe moves three rows, and a swipe
  towards event 1 meets the scroll after its own page and runs on to the top. That is the case
  the first-day check guards against: it sets the switch off when a short swipe sends two events.
- Lists move their own highlight, in pocket as on the glasses, so with menus as lists a burst
  moves three rows whatever the switches say.
- Controls run once by hand: with `A long swipe moves further` left on, `settle-pocket` fails on
  `Settle`, not `Talk`; with `SETTLE.phantomMs` at -1 it fails on `Answer`.
