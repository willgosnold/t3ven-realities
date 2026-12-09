# The open ear

Where the mic can stay open (`openMic`) and the phone's `Listen for T-3PO while the display is
awake` is on, the awake display listens with no hold. The strip ends with `ear` while the mic is
open. Speech that starts with "Hey T-3PO" opens a take for T-3PO from any screen, carrying the
speech the ear already heard; anything else is thrown away in the ear. Rest closes the mic. See
`docs/WAKE.md`.

## Sub-features

- `open-ear-mark`: `ear` at the end of the strip while listening; gone at rest and on the voice page.
- `open-ear-wake`: the name, with no hold, opens `-> T-3PO` from the deck and from a thread's screen, and its words after the name are kept.
- `open-ear-ignore`: speech without the name changes nothing on screen and sends nothing.
- `open-ear-rest`: rest closes the mic and the mark goes.
- `open-ear-check`: the first-day check's Mic step holds the mic open a minute and sets `Mic can stay open`.

## How to get to it (user POV)

- Glasses: phone page, Hardware, `Mic can stay open` (or the first-day check), then talk.
- Pocket: on from the start: its mic can stay open.
- Off: phone page, Settings, `Listen for T-3PO while the display is awake`.

## Driving it with verify.ts

Run `bun scripts/verify.ts run open-ear open-ear-pocket`.

Preconditions:

- Fake scenario `working`. The ear, and on the glasses the mic feeder, which the journeys start.
- `open-ear` runs with `?rest=25`. `open-ear-pocket` plays `ear/fixtures/open-ear-pocket.wav` once from when the page opens the mic: 8 s of quiet, "Run the tests again..." with no name, 3 s of quiet, then "Hey T-3PO, start a new thread...".

- **No mark yet.** (`open-ear`) On Now the strip has no `ear`: the G2 starts with `openMic` off.
- **Flip it.** The phone page, Hardware, toggle `Mic can stay open`. The strip ends with `ear`.
- **From the deck.** The journey plays `hey-t3po-new-thread.wav`. The page reads `-> T-3PO`, then the words without the phrase and `Tap sends.`; `click` logs `message.dispatch on T-3PO: "start a new thread ...`.
- **No name.** On `rotate staging certs`, the journey plays `run-tests-commit.wav`. After 9 s the thread is still on screen with `ear`, and nothing was dispatched.
- **From a thread.** The name again: `-> T-3PO`. `double_click` cancels, back on the thread with `ear`.
- **Rest.** Back on Now, which rests after 25 s: the mark goes.
- **Pocket.** (`open-ear-pocket`) The same on a thread's screen, with pocket's own mic: no change during the unnamed speech, then `-> T-3PO`, the confirm page, and the send.

## Gotchas

- A working thread's ticker rests four times later than Now, so the rest step goes back to Now.
- Moonshine writes "Hey T-3PO" as `83 p.o.` in the fixtures' voice. The spotter's careful read with the final model catches it, about 3 s into the stretch, so that wake is slower than one the quick words catch.
- The name must start a stretch of speech: after about 2 s of quiet, as the ear's detector splits them. Said mid-conversation after a short pause, it is part of a stretch already dropped.
- The simulator leaves a capture running when the mic goes back on within about 100 ms of an off, and the ear then hears two streams interleaved: a wake that misses while the strip still shows `ear`. The Even surface waits `MIC_SETTLE_MS` between them. To check, count the simulator's `cpal_alsa_in` threads; `scripts/mic-toggle.ts` and `docs/labs/mic-toggle.md` show how.
