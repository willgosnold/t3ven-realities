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
- `voice-t3`: with the voice setting's `speech` at `t3`, T3 Code's own speech (`/ws/voice`) writes
  the words, the take ends once they stop changing, and the correction is T3's cleanup or the
  ear's (`correctedBy`). The screens are the same as with the ear.
- `voice-pick`: the phone page's Models section, `Speech to text`, picks the ear or T3 Code, one
  line each with its cost; `Corrected by` shows only with T3. The next take uses the pick.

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

Run `bun scripts/verify.ts run voice-t3` for T3's speech. Same path, with `?speech=t3&correctedBy=t3`
and no release. The fake's `/ws/voice` hears no words, only loud audio, and writes
`run the tests again and commit if they pass` a word per 250 ms of it.

- **Start.** The server logs `voice start with 6 custom words`: the session's words went with the take.
- **Words.** `run the tests again` under `REC`: shot `01-t3-listening-words`.
- **Raw final.** Two seconds after the words stop changing, the take ends by itself:
  `run the tests again and commit if they pass` over `Tap sends.`: shot `02-t3-raw-final`.
- **Cleaned.** The fake's cleanup answers 0.8 s later: `Run the tests again and commit if they pass.`:
  shot `03-t3-cleaned`.
- **Send.** `click`. The server logs `message.dispatch on rotate staging certs: "Run the tests again`.

Run `bun scripts/verify.ts run voice-pick` for the pick on the phone page. No query: the app starts on
the ear, the default.

- **The row.** `Speech to text` reads `The ear: 3.4% word errors ...`, `T3 Code: 5.2% ...` and
  `one take at a time`. Shot `speech-ear`.
- **The ear's take.** Hold on `rotate staging certs`, play the clip: the ear's words over
  `Tap sends.`, and for a second the fake logs no `voice start`. Double tap cancels.
- **Pick T3.** Pick `t3` under `Speech to text`: `Corrected by` appears. Shot `speech-t3`. Pick
  `t3` under it: `T3's own cleanup takes 2.0 to 2.4 s, so it misses the 1.5 s cutoff today`.
  Shot `speech-t3-cleanup`.
- **The next take.** Hold again: the server logs `voice start with N custom words`, the words
  come from T3, and its cleanup is asked (`voice cleanup`). Shot `t3-take`.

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
  taps `Talk` sees it. With `speech` at `t3` it shows only when the phone is not paired.
- `voice-t3` is an `ear: true` journey only for the mic feeder; the ear it starts sits idle.
- The choice is the voice setting `t3ven.voice.v1` (`speech`, `correctedBy`). It has no row on the
  phone page yet; in dev, `?speech=t3` and `?correctedBy=t3` set it.
