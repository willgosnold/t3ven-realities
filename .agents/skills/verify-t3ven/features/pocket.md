# Pocket

Pocket is the same HUD in a phone browser (`pocket.html`), for when the glasses are not on: the
deck, menus, the ticker, typed words and speech, with the HUD drawn at phone size.

## Sub-features

- `pocket-deck`: Now and a card's menu, as on the glasses.
- `pocket-ticker`: a working thread's ticker.
- `pocket-typed`: typed words, confirmed and sent like spoken ones.
- `pocket-voice`: a hold records through the browser mic and the ear.
- `pocket-settings`: the settings sheet. `Settings` is 48 px tall, and `Back to the HUD` stays on
  screen however far the sheet scrolls.
- `pocket-parity`: the same three screens on the simulator and in pocket.
- `pocket-unpaired`: the unpaired screen points at pocket's own Settings.
- `pocket-drag`: a swipe dragged on steps again every 80 px, and dragging back steps back. Journey
  `pocket-drag`: one drag moves the deck three cards and a menu's highlight two rows.
- `pocket-bursts`: Simulate's Repeat swipes sends every swipe step as three events and a scroll
  after each page. Journey `settle-pocket` ([settle](settle.md)).

## How to get to it (user POV)

- Open `pocket.html` from the T3 server's tailnet name on the phone (`docs/GO-LIVE.md`). Over the tailnet it
  goes straight to the deck with nothing typed ([pairing](pairing.md), journey `pairing-tailnet`).

## Driving it with verify.ts

    bun scripts/verify.ts run pocket

It runs pocket on `dev/pocket-journey.html`, which reports every page that lands on the canvas,
so the journey asserts on the painted text as it does in the simulator.

- **Now.** `1/1 asked` over `? web: which migration first`. Shot `now`.
- **Menu.** `click`: `Answer`. Shot `card-menu`. Choose `Answer`: the question and `Keep separate`. Shot `question`.
- **Settings.** `Settings` measures at least 48 px tall. Phone `Settings`: Hardware, `Run the check`, Simulate, `Drop releases`. Scrolled to its end (over 1000 px), `Back to the HUD` is still inside the viewport. Shots `settings-scrolled-back-stays`, `settings-hardware`, `settings-simulate`.
- **Unpaired.** `Forget`, `Back to the HUD`: `T3ven Pocket ... Tap Settings below`. Shot `unpaired-points-at-settings`.

The older harness, `scripts/pocket.ts` on headless Chromium at 412x915, still drives the ear and
the parity shots: run `scripts/pocket-proof.sh`. By hand:

    bun scripts/pocket.ts up --fake question [--ear --wav ear/fixtures/run-tests-commit.wav] [--path @ear/record]
    bun scripts/pocket.ts input tap next double hold=1500 type="words" key=Enter
    bun scripts/pocket.ts shot docs/shots/<feature>/01-<name>.png [--hud]
    bun scripts/pocket.ts down

Preconditions:

- Chromium's headless shell in `~/.cache/ms-playwright`, or `$CHROME`.
- The ear's models, for the voice steps.

- **Deck.** `pocket.ts up --fake all`, then `input tap`. Shots `01-now`, `02-card-menu`.
- **Ticker.** `--fake working --ear --wav ear/fixtures/run-tests-commit.wav`, `tap next tap`. Shot `03-thread-ticker`.
- **Typed.** `input "type=Also check the edge-7 rollout..."`, `tap`. Shots `04-typed-confirm`, `05-typed-sent`; the fake logs `message to rotate staging certs`.
- **Voice.** `input hold=4500`, `tap`. Shots `06` to `08`.
- **Parity.** The simulator and pocket on `--fake approval`. `docs/shots/pocket/parity.png`.
- **Proof.** The shots in `docs/shots/pocket/` and the `message to` lines it prints.

## Gotchas

- `pocket-proof.sh` writes into `docs/shots/pocket/`, which is committed: check `git status`
  after a run and keep only what you meant to change.
- `pocket-proof.sh` asserts nothing but its own exit: open the shots and read them. The
  `pocket` journey asserts.
- Pocket's Hardware switches start all true and are its own; a check run in pocket never touches
  the glasses' switches. Simulate is the way to make pocket worse.
- Pocket's rebuild answer starts true, so its menus are firmware-style lists with a boxed
  highlight, while the G2 starts on text menus. A first-day check in pocket that finds rebuilds
  slow (Simulate's delay) switches pocket to text menus; flip `Page rebuilds are quick` back on.
- Pocket state lives in `.pocket/`, apart from the simulator's `.sim/`; `pocket.ts down` stops it.
  Its `--ear` writes recordings to `.pocket/ear-data`, and `--path @ear/<page>` opens a page the
  ear serves itself ([recorder](recorder.md)).
- A journey with `surface: "pocket"` and a `path` opens that page instead of the journey page; it
  has no hand, so it uses `j.evaluate`.
- `--live` adds a demo question on the real server, fenced to the demo tag, and cleans it up.
