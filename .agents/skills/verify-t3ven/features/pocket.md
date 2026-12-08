# Pocket

Pocket is the same HUD in a phone browser (`pocket.html`), for when the glasses are not on: the
deck, menus, the ticker, typed words and speech, with the HUD drawn at phone size.

## Sub-features

- `pocket-deck`: Now and a card's menu, as on the glasses.
- `pocket-ticker`: a working thread's ticker.
- `pocket-typed`: typed words, confirmed and sent like spoken ones.
- `pocket-voice`: a hold records through the browser mic and the ear.
- `pocket-settings`: the settings sheet.
- `pocket-parity`: the same three screens on the simulator and in pocket.

## How to get to it (user POV)

- Open `pocket.html` from the T3 server's tailnet name on the phone (`docs/GO-LIVE.md`).

## Driving it with verify.ts

Pocket has its own harness, `scripts/pocket.ts`, on headless Chromium at 412x915, and its own
journey script. `verify.ts` does not drive it yet. Run `scripts/pocket-proof.sh`. By hand:

    bun scripts/pocket.ts up --fake question [--ear --wav ear/fixtures/run-tests-commit.wav]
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
- It asserts nothing but its own exit: open the shots and read them.
- Pocket state lives in `.pocket/`, apart from the simulator's `.sim/`; `pocket.ts down` stops it.
- `--live` adds a demo question on the real server, fenced to the demo tag, and cleans it up.
