# Text menus

Menus as lines of a text body with a cursor, instead of firmware lists. A list costs a page
rebuild to open, close or change, and on the glasses a rebuild is the slow call that flickers.
Nothing here has run on a G2.

## Facts, simulator 0.9.5

From `labs/menus.html` (`bun scripts/sim.ts up --path "/labs/menus.html?mode=fit"`), which logs
every raw event.

| Question | Answer |
|---|---|
| Scroll events on a capturing text container whose text fits | One `textEvent` per swipe: 2 down, 1 up, at either end, every time |
| Do they repeat while the operator keeps swiping | Yes, one per swipe. A long continuous ring swipe is unverified |
| Does the firmware scroll overflowing text itself | Yes: a line per swipe, a scrollbar, and no event until the last line shows (shot below) |
| `textColor` on `textContainerUpgrade` | Re-levels the container in place |
| Overlapping text containers | Draw, both visible |

![Overflowing text: the firmware scrolled it three lines and told the app nothing](../shots/text-menus/fact-overflow-firmware-scrolls.png)

So a text menu must never overflow its body, and `layout` keeps it to the body's lines.

## The cursor

Three treatments in the simulator's own font, each with the cursor two rows down.

| Treatment | Look | Text updates per move | Hardware it needs |
|---|---|---|---|
| A: `> ` on the row, the rest indented | Reads with any brightness | 1 (the body) | Nothing new |
| B: the row bright (4), the rest dim (1), two overlapping containers | Faint: levels 1 and 4 differ little in the shot, and Even says adjacent levels barely differ on glasses | 2 | Levels that show, and overlap |
| C: A and B together | Strongest | 2 | As B |

![A: marker](../shots/text-menus/cursor-a-marker.png)
![B: brightness](../shots/text-menus/cursor-b-brightness.png)
![C: both](../shots/text-menus/cursor-c-both.png)

A ships. It is the only one that reads when every level looks the same, which
`docs/ASSUMPTIONS.md` builds on, and it costs one text update a move. The Decision and Actions
mock-ups in `docs/SPECS.md` already draw it. C is the upgrade once the glasses show that levels
differ: the firmware list in the simulator also dims the rows it is not on.

## Measurement

`scripts/measure-home.ts` replays ten minutes of the live shell (recorded read-only, 1434 frames)
through the real update, view, layout and patch. `--session` plays one errand every 30 s through
pocket's model of the glasses: glance at a card menu, snooze and back out, open a thread and send
a quick reply, browse Working, swipe the deck. A swipe on a list moves the firmware's highlight
and costs no bridge call, as on the glasses. Rest after 30 s.

    bun scripts/measure-home.ts replay shell.jsonl --session --rest 30 --menus list
    bun scripts/measure-home.ts replay shell.jsonl --session --rest 30 --menus text

| 9.9 min, 368 gestures, 4 quick replies | Rebuilds | Text updates | Bridge calls |
|---|---|---|---|
| Lists | 61 | 461 | 522 |
| Text menus | 1 | 625 | 626 |
| Same shell, no gestures, either way | 1 | 268 | 269 |

- The no-gesture row is the control: without menus the two paths send the same calls, so every
  difference is the menus. The one rebuild in each text row is the first paint.
- Text menus trade 60 rebuilds for 164 text updates: a move in a menu (1 update, where a list
  moves for free) and opening or closing a menu over a card (2: the strip, which names the
  thread, and the body).
- On bridge time alone text menus win when a rebuild costs more than about 160 ms
  (60 R > 164 x 59 ms). Nobody has measured a rebuild on a G2. Even says it flickers, which no
  text update does.
- Where text menus lose: the cursor waits on a round trip to the phone, about 59 ms plus the
  event's way in, where a list's highlight moves in the firmware at once. The day-one check in
  `docs/ASSUMPTIONS.md` judges it by feel.

## Journeys

Every journey on the fake T3, once per path, all passing at this branch's head. Page rebuilds
counted in each run's `paints.txt`, the first paint included. `menus` forces text on both runs.

| Journey | Lists | Text menus |
|---|---|---|
| actions | 15 | 1 |
| card | 8 | 1 |
| decide | 8 | 1 |
| notify | 5 | 1 |
| now | 5 | 1 |
| pairing | 3 | 3 |
| reply | 3 | 1 |
| rest | 1 | 1 |
| t3po | 5 | 3 |
| t3po-model | 1 | 1 |
| t3po-undo | 7 | 3 |
| thread | 6 | 1 |
| voice | 6 | 3 |
| voice-revise | 6 | 3 |
| menus | 1 | 1 |

The rebuilds left with text menus enter and leave the voice and pairing pages, whose hint band
changes the containers.
