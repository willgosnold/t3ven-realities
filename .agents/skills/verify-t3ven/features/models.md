# Models

The phone page's Models section has one row per model the app calls: T-3PO's (on its thread),
the card summaries' (on the digest service), and the ear's voice correction and engine (on the
ear). Each choice lives with the service that makes the call, so every surface gets the same; a
service that does not answer, or is older, shows its row as unavailable with `Try again`.

## Sub-features

- `models-t3po`: T-3PO's model and Reset ([T-3PO](t3po.md), journey `t3po-model`).
- `models-digest`: `Card summaries`: `Summary model` (Haiku, Sonnet or Opus 5.5, or Off, each
  with its cost) and `Summary effort` (low, medium, high). A digest service older than the effort
  setting shows no effort field.
- `models-speech`: `Speech to text`: the ear or T3 Code, kept on the device; see [voice](voice.md),
  journey `voice-pick`.
- `models-fixed`: `Fixed, no choice`: one read-only line, as the ear reports it at `/settings`:
  Moonshine, Silero VAD and the lexicon's Piper voices. No line without an ear that reports it.
- `models-correction`: `Voice correction`: model and effort, or Off; applies from the next words.
- `models-correction-timing`: under `Voice correction`, one line from the ear's
  `/v1/corrections`: `In time N of M in the last day ... Typical x s, slow ones y s.` A second,
  red line only when fewer than 8 in 10 of at least 5 arrived in time, saying what to change.
  No line before the ear has counted any, or from an ear older than the route. Journey
  `models-timing`.
- `models-engine`: `Voice engine`: the engines on disk; applies when the ear restarts.
- `models-unavailable`: an unreachable service's row says `Unavailable` and offers `Try again`.

## How to get to it (user POV)

- Open the app's phone page, scroll to Models.

## Driving it with verify.ts

Run `bun scripts/verify.ts run models`, and `bun scripts/verify.ts run models-timing` for the
timing line.

Preconditions:

- Fake scenario `digest`, `?rest=never`, `--digest stub`, and an ear of the journey's own on a
  free port whose settings file is `.sim/ear-settings.json`. Neither touches a deployed service.

- **Defaults.** `Card summaries  Sonnet 5.5 at low effort writes each finished card ...`, `Voice correction  Haiku 5.5 fixes names ...`, `Voice engine  Writes the final text ...`. Shot `models-default`.
- **Correction.** Pick `Sonnet 5.5` under `Correction model`. The row reads `Sonnet 5.5 fixes names`, and `.sim/ear-settings.json` holds `"model":"sonnet"`.
- **Fixed.** `Fixed, no choice` names `Moonshine base`, `Silero VAD v5` and `Five Piper voices`. Shot `models-fixed`.
- **Effort.** Pick `Medium` under `Summary effort`. The row reads `Sonnet 5.5 at medium effort writes`, and `.sim/digest.json` holds `"effort":"medium"`. Shot `models-digest-effort`.
- **Timing, good day** (`models-timing`). The journey writes a day of invented counts into its
  ear's `.sim/ear-data/correction-timing/` with the ear's own log, then reloads. The row reads
  `In time 67 of 72 in the last day, 3 of them yours. Typical 1.x s, slow ones 1.x s.` and no
  advice. Shot `timing-good`.
- **Timing, bad day.** Counts with 29 late, reload: `In time 43 of 72 ...`, then `Too many come
  later than 1.5 s ... Haiku 5.5 at low effort is already the fastest pick`. Shot `timing-bad`.
- **Digest.** Pick `Off` under `Summary model`. The row reads `Off: cards show the reply's first lines`, and `.sim/digest.json` holds `"model":"off"`. Shot `models-changed`.

## Gotchas

- The row shows what the service answered to the change, not what was picked: a refused change
  keeps the old value and says the service did not take it.
- The engine is not changed in the journey: it applies only after an ear restart, which the
  journey's ear would need models for twice.
