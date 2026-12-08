# Voice

Hold talks. The strip names where the words go and shows `REC` while the mic is open, words
appear while the operator speaks, release (or a tap, or silence) ends it, and a confirm page
sends on a tap. Words to a working thread steer its running turn.

## Sub-features

- `voice-hold`: a hold opens the voice page, `steer -> <thread>  REC` on a working thread.
- `voice-partials`: words appear while speaking.
- `voice-confirm`: `Tap sends. Double tap cancels.` after release.
- `voice-steer`: the words land in the running turn; the strip says `Steered`.
- `voice-tap-path`: `Talk` rows on Actions and on a card's menu open the same page.
- `voice-revise`: about a second after the final, the ear's correction (fillers dropped, names
  fixed) replaces it in place, and a tap sends what is shown. Words to T-3PO skip it.

## How to get to it (user POV)

- Hold on any screen. Or tap `Talk` on Actions or a card's menu.

## Driving it with verify.ts

Run `bun scripts/verify.ts run voice`.

Preconditions:

- Fake scenario `working`: `infra: rotate staging certs`, a long run.
- The ear and the mic feeder, which the journey starts (`ear: true`).

- **Open the thread.** Base card `click`, choose `Working`, choose `rotate staging certs`.
- **Hold.** `long_press`. The strip reads `steer -> infra: rotate staging certs` and `REC`.
- **Speak.** The journey plays `ear/fixtures/run-tests-commit.wav`. Words replace `Listening...`.
- **Release.** `long_press_release` after 5 s. The page reads `Tap sends. Double tap cancels.`.
- **Send.** `click`. The server logs `message.dispatch on rotate staging certs: "Run the tests again and commit if they pass.`, a page says `Steered`, and the ticker shows `You: Run the tests again...`.
- **Proof.** Shots `01-listening-words`, `02-confirm`, `03-steered-reply`; `paints.txt` has every partial.

Run `bun scripts/verify.ts run voice-revise` for the correction. Same path, with
`ear/fixtures/fillers-staging-certs.wav` and no release: the ear ends the take on silence.

- **Raw final.** `Um, so I'll rotate the staging certs first...` over `Tap sends.`: shot `01-raw-final`.
- **Corrected.** About 1 s later the same page reads `So I'll rotate...`: shot `02-revised`.
  `paints.txt` shows both as text upgrades, not rebuilds.
- **Send.** `click`. The server logs `message.dispatch on rotate staging certs: "So I'll rotate`.
  The strip says `Sent` at once, then `Steered` when T3 answers.

## Gotchas

- The correction runs Claude Haiku through the Claude Code CLI on the ear's machine. With no
  CLI (or `--no-revise`) the ear sends no revision and `voice-revise` fails at `02-revised`.
  It lands about 1 s after the final; the ear drops one later than 1.5 s.
- With `Send without confirming` on (`?autosend=1` in dev), a correction that changes the words
  starts `Sends in 2` again, timer included. No journey drives it; unit tests in
  `src/hud/screens/voice.test.ts` do, and `docs/GAUNTLET-2.md` has the simulator's paint times.

- Without the mic feeder the first hold hangs the simulator for good. Only `ear: true`
  journeys may hold; the driver refuses otherwise.
- Partials are rough (`Run the 10`, `Wrong the tests`); assert the final text.
- The fake's working thread answers a steer at once with `changed course`, so the `You:` line
  shows for under a second. Use `j.saw`.
- `No ear. Set it up on your phone.` shows when no ear is configured: any non-ear journey that
  taps `Talk` sees it.
