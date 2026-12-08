# Menus as text

Every menu (a card's, the base card's, Snooze, Working, Actions, Quick reply, a question's
choices, an approval) describes its rows once, and the profile paints them. While rebuilds count
as slow (`hardware.rebuild` false, the default) the rows are lines in the body with `> ` on the
cursor's row: a swipe moves the cursor, a tap does that row, and the page is never rebuilt after
the first paint. With `--menus list` the same rows are a firmware list.

## Sub-features

- `menu-cursor`: `> ` marks one row; a swipe moves it a row, held at the first and last.
- `menu-tap`: a tap does the row under the cursor.
- `menu-rest`: the glasses rest over an open menu and wake to it, the cursor where it was.
- `menu-no-rebuild`: opening, moving, closing, resting and waking are text updates.
- `menu-both-paths`: every journey passes with `--menus list` and with text menus.
- `menu-cold-start`: a wake that cold starts on a menu brings it back, cursor on its start row.
- `menu-start`: a menu starts on its first row that does not send: a card's on `Answer` or
  `Open`, the rows that send above it. As a list `Answer` or `Open` is drawn first. Quick reply,
  where every row sends, starts on its first.
- `menu-late-row`: a row that arrives (T3's suggestion, seconds after the menu opened) never
  moves a row that sends under the cursor, and a tap then opens and sends nothing.

## How to get to it (user POV)

- Tap a card on Now, then swipe.

## Driving it with verify.ts

Run `bun scripts/verify.ts run menus menus-sends menus-sends-list`.

Preconditions:

- Fake scenario `all`, `?menus=text&rest=10`: menus as text, rest after 10 s.

- **Cursor.** `click` on the question card. Rows `Answer`, `Talk`, `Snooze`, `Settle`, the cursor on `Answer` (shot `01`). `down` moves it to `Talk`; three more hold it on `Settle` (shot `02`); `up` puts it on `Snooze`.
- **Rest.** No input for 10 s: the strip says `N waiting`, nothing else is lit (shot `03`). `click` wakes the menu with the cursor still on `Snooze` (shot `04`).
- **Tap.** `click` opens `1 hour`, `3 hours`, `Tomorrow`, the cursor on `1 hour`.
- **Working.** `double_click` twice back to Now, `down` to `End of the deck`, `click`, choose `Working`, then choose `rotate staging certs` by name: it opens (shots `05`, `06`).
- **No rebuild.** The journey fails if the page was rebuilt after the first paint.
- **Cold start.** `up` to the question card, `click`, then `j.reload()`: `Answer`, `Talk`, `Snooze`, `Settle` come back with the cursor on `Answer`. Shot `07-menu-after-cold-start`; the reload is the one rebuild after the first paint.
- **Both paths.** `bun scripts/verify.ts run all --menus list` and `run all` without it.

Journeys `menus-sends` (`?menus=text&rest=never`) and `menus-sends-list` (`?menus=list&rest=never`),
fake scenario `late`: one finished card whose suggestion `commit this` comes 45 s after its run, some 15 s
after the simulator is up.

- **Opens on Open.** `1/1  done`, `click`. The rows are `Open`, `Talk`, `Snooze`, `Settle` right under the strip, the cursor on `Open` (shot `01-menu-before-suggestion`).
- **The suggestion lands.** As text: `Send "commit this"` above `Open`, the cursor still on `Open` (shot `02-suggestion-above-cursor-on-open`); `up` puts it on the suggestion, `down` back. As a list: `Open`, `Send "commit this"`, `Talk`, so the rebuild's highlight is on `Open` (shot `02-suggestion-under-open-first`).
- **Tap.** `click` opens the thread, and the server logs no `message.dispatch` for 3 s (shot `03-tap-opened-sent-nothing`).

## Gotchas

- `j.choose` and every `j.see` read a text menu's rows plain, one per line, as a list shows them,
  so a journey's assertions hold on both paths. `j.cursorRow()` is the row under the cursor.
- The menus journey sets `?menus=text` itself, so `--menus list` does not change it.
- The fake has one working thread, so Working's cursor has nowhere to move; the card menu proves
  the moves.
- `late` stays out of scenario `all`: its suggestion lands after boot and would add a row under
  the other journeys. Its 45 s counts from the fake's start, so a much slower simulator boot
  would let the row land before the menu opens, and the journey fails at its first `see`.
