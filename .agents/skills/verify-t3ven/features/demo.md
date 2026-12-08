# The demo film

The five-second story that `scripts/demo-overlay.ts` lays over a first-person clip, filmed from
the real app: a thread works, its card arrives, a tap opens the menu, a swipe puts the cursor on
T3's suggestion, a tap sends it, and the thread works again. The journey films the glasses at
30 fps and times every gesture, so the clip shows the app's own frames at its own pace.

## Sub-features

- `demo-film`: `film/` and `film.json` in the evidence folder: each distinct frame with the time it
  was taken, each gesture's time, and the mark `card`.
- `demo-story`: the beats above, in real time, inside the five seconds after one second of lead.

## How to get to it (user POV)

- Wait on Now while a thread works; when its card arrives, tap, swipe up onto the suggestion, tap.

## Driving it with verify.ts

Run `bun scripts/verify.ts run demo`, or `bun scripts/demo-overlay.ts capture`, which runs it
into `~/.local/share/t3ven/demo/capture`.

Preconditions:

- Fake scenario `demo` at speed 1: `web: add dark mode to settings` edits files for 50 s, long
  enough for the simulator to boot, then stops with a short reply, and T3's suggestion
  `commit and open a PR` arrives 1.5 s later. The message starts a second run that works for
  12 s. `?rest=never` keeps the glasses awake; `--digest down` keeps the reply's own first lines.

- **Working.** The base card says `All clear`, `1 agent working`. Filming starts.
- **Card.** `1/1  done just now`, `+ web: add dark mode to settings`, `Dark mode is in. ...`. Mark `card`.
- **Menu.** 1.7 s later, after the suggestion: `click`. `Send "commit and open a PR"` above `Open`, the cursor on `Open`.
- **Cursor.** `up`: the cursor on `Send "commit and open a PR"`.
- **Sent.** `click`: the fake logs `message.dispatch ... "commit and open a PR"`, the strip flashes `Sent`, then Now with `Started` and `1 agent working`. Filming stops 3 s later.

## Gotchas

- The suggestion arrives 1.5 s after the run ends, as T3 Code sends it, so the first tap waits for
  it; a tap sooner opens a menu with no row that sends (`menus-sends`).
- Gestures are 600 ms apart, the Driver's pace. The text menu's scroll animates over about 300 ms
  in the simulator, and the film keeps every step of it.
- The scenario runs only by name: in `all` its card would move the other scenarios' cards.
