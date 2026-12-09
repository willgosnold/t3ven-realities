# The ear's recorder

A page the ear serves at `/record` where the operator reads sentences aloud. Two rounds:
`Starter sentences`, the 40 public sentences the bench scores, and `Your words`: the lexicon's
words the operator wrote and their project names, in the operator's own sentences or in
templates. Each recording goes to the ear's corpus with its sentence and teaches the lexicon as
it lands (`docs/EAR.md`, Record your own voice; Lexicon, Your own voice).

## Sub-features

- `recorder-page`: `Ear recorder`, `Starter sentences` and `Your words`, `Sentence N of 40`, the
  sentence, `Tap to record`, `Back`, `Skip`.
- `recorder-words`: the `Your words` round, its end, and its empty state: journeys `words-round`
  and `words-round-done`, in [words.md](words.md).
- `recorder-save`: tap, read, tap: `Recording...`, `Saving...`, `Saved sentence N (x.x s).`
- `recorder-secret`: over the tailnet the page reads `Connected over your tailnet as <login>` and
  asks for nothing (the ear's `GET whoami`); elsewhere uploads need the ear's secret, pasted once
  and kept in the browser. The journey runs the second path: pocket's ear has no Serve in front.

## How to get to it (user POV)

- Chrome on the phone: `https://bob.tail3b824a.ts.net/ear/record`. Off the tailnet, paste the ear's secret.
- The Words page's `Record your words` link opens `.../record?round=words`.

## Driving it with verify.ts

Run `bun scripts/verify.ts run recorder`.

Preconditions:

- The ear's models in `~/.cache/t3ven-ear`, and Chromium for pocket.
- The journey runs on pocket's harness with `--ear --path @ear/record` and plays
  `ear/fixtures/run-tests-commit.wav` as Chromium's fake mic. That ear writes to
  `.pocket/ear-data/corpus`, never the operator's corpus in `~/.local/share/t3ven-ear`.

- **Page.** `Ear recorder` and `Sentence N of 40`. Shot `01-recorder`.
- **Record.** The journey pastes the secret pocket's ear takes, taps `Tap to record`: `Recording...`. Shot `02-recording`.
- **Save.** Four seconds later `Tap when done`: `Saved sentence N (x.x s).` Shot `03-saved`.
- **Proof.** One more `.json` in `.pocket/ear-data/corpus`, holding the sentence that was on the
  page, beside its WAV.

## Gotchas

- The page has no journey hand, so the journey reads and taps it with `j.evaluate`, and shoots it
  with `j.phoneShot`.
- Chromium's fake mic plays the WAV once, from when the page opens the mic: a second recording in
  the same run is silence.
- The page keeps its place in `localStorage`, so a rerun reads the next sentence. Recordings pile up
  in `.pocket/ear-data`; delete it when you like.
- Without the secret, or with a wrong one, the page says `Not saved: ...` and keeps the
  sentence: `ear/ear.test.ts` proves that, not the journey.
