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
- `menu-cold-start`: a wake that cold starts on a menu brings it back, cursor on its first row.

## How to get to it (user POV)

- Tap a card on Now, then swipe.

## Driving it with verify.ts

Run `bun scripts/verify.ts run menus`.

Preconditions:

- Fake scenario `all`, `?menus=text&rest=10`: menus as text, rest after 10 s.

- **Cursor.** `click` on the question card. Rows `Answer`, `Talk`, `Snooze`, `Settle`, the cursor on `Answer` (shot `01`). `down` moves it to `Talk`; three more hold it on `Settle` (shot `02`); `up` puts it on `Snooze`.
- **Rest.** No input for 10 s: the strip says `N waiting`, nothing else is lit (shot `03`). `click` wakes the menu with the cursor still on `Snooze` (shot `04`).
- **Tap.** `click` opens `1 hour`, `3 hours`, `Tomorrow`, the cursor on `1 hour`.
- **Working.** `double_click` twice back to Now, `down` to `End of the deck`, `click`, choose `Working`, then choose `rotate staging certs` by name: it opens (shots `05`, `06`).
- **No rebuild.** The journey fails if the page was rebuilt after the first paint.
- **Cold start.** `up` to the question card, `click`, then `j.reload()`: `Answer`, `Talk`, `Snooze`, `Settle` come back with the cursor on `Answer`. Shot `07-menu-after-cold-start`; the reload is the one rebuild after the first paint.
- **Both paths.** `bun scripts/verify.ts run all --menus list` and `run all` without it.

## Gotchas

- `j.choose` and every `j.see` read a text menu's rows plain, one per line, as a list shows them,
  so a journey's assertions hold on both paths. `j.cursorRow()` is the row under the cursor.
- The menus journey sets `?menus=text` itself, so `--menus list` does not change it.
- The fake has one working thread, so Working's cursor has nowhere to move; the card menu proves
  the moves.
