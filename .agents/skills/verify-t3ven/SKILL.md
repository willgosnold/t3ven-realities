---
name: verify-t3ven
description: Drive the t3ven-realities glasses app the way the operator does and prove a feature works, in the Even Hub simulator (glasses HUD and phone page) or pocket (the browser HUD), with scripted journeys per feature, screenshots, and the Markdown that embeds them in a PR. Use before you claim a visible change works, to screenshot a screen for a PR, or when a feature looks broken.
---

# Verify t3ven-realities

Proof is the app on its real surface, not a passing test. A **journey** is a script that drives
one feature end to end against the fake T3 server and leaves **evidence**: screenshots, a
transcript of every gesture and the screen it led to, every page painted, and the server's log
of what the app asked it to do. The feature map in [`features/`](features/README.md) says, per
feature, how a user reaches it, which journey drives it, and what proves it.

## Fences

These are the operator's rules from `AGENTS.md` (Fences) as they bind a drive.

- The fake T3 (`--fake <scenario>`) is the default. Every journey runs on it.
- The real T3 server in `.env.local` is the operator's workspace. Drive only threads whose title
  starts with this checkout's demo tag (`scripts/lib/tag.ts`); `bun scripts/sim.ts up` without
  `--fake` fences the HUD to them. Launch them with `bun scripts/demo.ts launch <name>` and remove
  them with `bun scripts/demo.ts cleanup`.
- `sim.ts up --all` shows every real thread, for read-only shots. Send it no input.
- A hold needs the mic feeder (`ear: true` journeys start it). Without it the first hold hangs
  the simulator for good, so `Driver.press("long_press")` refuses outside an ear journey.
- Shots never show a token or the operator's real thread text.

## Launch

A journey launches its own instance: `bun scripts/verify.ts run <journey>` stops this checkout's
simulator, starts vite, the fake T3 and the simulator on free ports (`scripts/sim.ts`), opens the
real app on `dev/journey.html`, and waits for the first page that takes input plus 3 s. An ear
journey also starts the ear (`ear/main.ts`, models in `~/.cache/t3ven-ear`) and the mic feeder
(`scripts/ear-sim-mic.ts`). Ready is printed as `ready in N s` at the top of the transcript.
Each checkout has its own ports and `.sim/` state, so parallel worktrees never collide. The
simulator never shows on a desktop.

For a screen no journey reaches, launch by hand:

    bun scripts/sim.ts up --fake <scenario> [--speed 2] [--path "/?dev=0"]

`?dev=0` starts unpaired, without the `.env.local` session. For speech by hand, run
`bun scripts/ear-sim-mic.ts serve` and `bun ear/main.ts` first, start the simulator with
`ALSA_CONFIG_PATH=.sim/asound.conf`, and play a WAV with `bun scripts/ear-sim-mic.ts play <wav>`.

Scenarios are listed in `scripts/fake-t3.ts`'s header. Without `--fake` the app talks to the
real server, fenced as above. Pocket has its own harness: see [`features/pocket.md`](features/pocket.md).
T-3PO for Android runs on an Android emulator, not here: see [`features/android.md`](features/android.md).

## Doctor

    bun scripts/verify.ts doctor

Read-only. Each line starts `ok`, `NO` (fix it before you drive) or `-` (information). It says
whether the simulator is installed, whether this checkout's simulator is up and
answering, which page and which T3 it runs against (fake, fenced live, or unfenced `--all`),
which ear and mic feeder `verify.ts` started, and what evidence exists. Run it first, and again
after any journey fails before you drive again. Evidence it lists is from an earlier run, maybe
on older code: rerun the journey rather than cite it.

## Drive

    bun scripts/verify.ts list                    # every journey, its feature and scenario
    bun scripts/verify.ts run <journey>...        # one or more; `all` runs every journey
    bun scripts/verify.ts run card --out docs/shots/card    # evidence where the PR wants it
    bun scripts/verify.ts run all --menus list    # menus as firmware lists instead of text

It prints a Markdown table, one row per journey: `| name | pass or FAIL | time | evidence |
failure |`. A journey is ready about 30 s after it starts and takes 20 to 110 s in all; `run all`
takes about ten minutes. A failure names the regex it waited for and the screen it got. Read `transcript.txt` next to the shots before you
guess.

A journey is a file in `scripts/journeys/`, listed in `scripts/journeys/index.ts`. Its `run(j)`
uses the `Driver` in `scripts/lib/journey.ts`:

| Call | Does |
|---|---|
| `j.see(/re/)` | waits until the glasses page text matches; lists show one row per line |
| `j.saw(/re/)` | any page painted since the last gesture matched: a 3 s notice such as `Sent` |
| `j.changes()` | waits for the glasses to change with no input: a ticker |
| `j.press("click", "down")` | gestures: `up down click double_click long_press long_press_release` |
| `j.choose(/^Row$/)` | scrolls the menu on the glasses to that row and taps it, as a list or as text |
| `j.cursorRow()`, `j.rebuilds()` | the row under a text menu's cursor; page rebuilds so far |
| `j.shot("name")`, `j.phoneShot("name")` | `NN-name.png` of the glasses, or of the phone page |
| `j.tapPhone("Pair")`, `j.fillPhone("Pairing code", v)`, `j.togglePhone(label)`, `j.seePhone(/re/)` | the phone page, by visible label |
| `j.server(/re/)` | waits for the fake's `[fake-t3] command ...` line: the side effect |
| `j.never(/re/, ms)` | waits `ms` and fails if the fake logged a matching line since the last match: an effect that must not happen |
| `j.glassesHistorySince()` | the text of every page painted since the last gesture, to catch a page that flashed by |
| `j.say("ear/fixtures/x.wav")` | plays speech into the simulator's mic (ear journeys) |
| `j.background(name, args, env)`, `j.logged(name, /re/)`, `j.fakeOrigin()` | a helper process, such as the notifier |
| `j.reload()` | loads the app's page again and waits for its first paint: a cold start mid-session |
| `j.evaluate(js, what)` | pocket only: runs `js` in a page with no hand, such as the ear's recorder (`path: "@ear/record"`) |
| `j.type("words")` | pocket only: types into the words field and taps Send, the operator's own words |

The page text comes from `dev/journey.html`: the real app, whose bridge calls are tapped and
reported to the runner. Input still goes only through the simulator, so the app sees exactly
what the glasses send. Assert on exact copy and on the server line, and shoot each state you
assert. A journey that cannot pass because the fake lacks something fails, and the feature file's
Gotchas says why. Change the fake or the app, never the assertion.

By hand: `bun scripts/sim.ts input click sleep=1500 double_click`, `bun scripts/sim.ts shot
<file.png> [--webview]` and `bun scripts/sim.ts console`. The simulator ignores input until a
few seconds after the first page. `/dev/bridge-log.html` logs whether each paint was a text
update or a rebuild.

## Evidence

A run leaves, in `.sim/evidence/<journey>/` (or `--out`):

- `NN-<name>.png`: each shot. Open every one and read it before you cite it.
- `transcript.txt`: every action (`>`: a gesture, a phone tap, a mic clip), every check that
  passed (`=`: the screen it matched, `= server:` the fake's line, `= since the last gesture:` a
  brief notice), every shot (`#`, with the screen), then `PASS` or `FAIL`.
- `paints.txt`: every page the bridge was given, with its time and whether it was a rebuild.
- `server.txt`: the fake's log, one line per command the app sent. `console.txt`: the app console.

Proof is the user's path, the screen it led to, and the side effect on the server, all three.
`sim.ts down` and `verify.ts down` leave the evidence in place. A rerun replaces the journey's
folder; pass `--out /tmp/<name>` to keep the last run.

**Every PR that changes something visible embeds its screenshots in the PR body as images**
(`AGENTS.md`, Delivery). Run the journey with `--out docs/shots/<feature>`, commit the shots you
cite, push, then:

    bun scripts/verify.ts md docs/shots/<feature>     # or the .png files themselves

It prints one `![...](https://raw.githubusercontent.com/...)` line per shot, pinned to HEAD, and
exits non-zero if a shot is not committed or HEAD is not pushed. Paste the lines that prove the
feature under `Why` and the rest under `Verification`, with the journey's result table. Open the
PR on GitHub and check that the images render.

## Cleanup

    bun scripts/verify.ts down     # the ear and mic feeder verify.ts started, then sim.ts down
    bun scripts/sim.ts down        # if you launched by hand
    bun scripts/demo.ts cleanup    # if you launched demo threads on the real server

A journey brings its own instance down when it ends, pass or fail, so after a finished `run`
nothing is left. `verify.ts down` is for a run you killed, and prints nothing. Stop what you
started by its pid, as these do. Leave `.sim/evidence/` for the next reader.

## Keep the map honest

The feature map is the maintained source. When you change what a user sees or does, update the
feature file and its journey in the same PR. The upkeep pass is `/maintain-verification-skill`.
