# Gauntlet, 2026-12-08

One operator session over the whole app, at `7c7a8aa`. Simulator 0.9.5 against the fake server
(`--fake all`) and against live demo threads on bob, with the ear running and WAV speech fed into
the simulator's mic. Every step was screenshotted and read; paints were counted with
`/dev/bridge-log.html`. Shots: `docs/shots/gauntlet/`.

## Defects fixed

Each has a test that failed before its fix, in its own commit.

| Defect | Evidence | Fix |
|---|---|---|
| A card's menu outlived its card. After a voice send from it the operator stayed on the menu of a working thread, still offering Snooze and Settle. When that thread finished, a `Send "..."` row arrived at the top, and my next tap on `Open` sent a suggestion I had not read. | Live, demo threads, `01`, `02`; fixed in `09` | The menu and Snooze live only while the card is in the deck. |
| `Talk` on a question card's menu, a hold on that menu and a hold on Snooze sent a message, which leaves the question pending. A hold on the card itself answered it. | Fake `question`, strip `->`; fixed in `10` | All use `talkTo`, as the card does. |
| A thread that finished while on screen stayed unseen: back on Now it was a new `+` card, and unread in T3 Code. T3 Code's client visits the thread on screen. | Fake `approval`: Allow, it finishes, `+` | Thread and Question want `seeing(t)`, a visit while unseen or never visited. Opening no longer visits by hand. |
| T-3PO read `No project: T-3PO` on its card, strips and voice destination. | Live, `03` | The project is dropped for a thread tagged T-3PO. |
| A long suggestion was cut on its row and sent on one tap. | Fake `suggestion`, `04` | A cut row opens the voice confirm page with the whole text, `05`. A short one still sends on one tap. |
| Cold start on page 2 of a reply dropped to home: the saved Thread screen's `page` record failed to decode. | Unit test | Screen fields may be records of scalars. |
| Strips printed the whole project (`remnant-decomposition: ...`) while the card cut it to `remnant`, so strips lost the title first. Two ways to name a thread. | Unit test | One `threadName`, used by the card face too. |
| `Steered`/`Started` waited for the 300 ms data paint window: painted at 309 ms though the server answered at 72 ms (`docs/shots/voice/timings.md`). | Bridge log | A notice paints at once. After the fix it lands with the msg (step 31 of the session). |
| A refused approval was only logged, so the strip said nothing; the driver hand-built the command `commands.ts` already had. | Unit test | Builder, and `Answer failed` in the strip. |
| The fake echoed a steer with its HUD suffix, so the reply's HUD block read `<1 to 4 lines, plain ASCII...>`. | Fake `working`, after reload | The fake strips the suffix. |

Also: one "working" rule instead of three, and `docs/SPECS.md` describes the app as it is.

## Suspects

- **`2/2 waiting` after sending a suggestion: cleared, by design.** The demo thread (Haiku)
  finished within seconds and came back as the newest `+` card, ahead of the card held under the
  operator's eyes, as SPECS asks. Reproduced on the fake. The card that stays on the menu (above)
  was the real defect nearby.
- **`No project: T-3PO`: confirmed, fixed.**
- **Long suggestion cut on its row: confirmed, fixed** with the confirm page.
- **Long titles cut with no way to see the rest: confirmed, a judgment call** (below). The strips
  now cut the project first, which helps.
- **`Steered` lags by the paint timer: confirmed, fixed.**
- **Silence-ended voice, about 3.5 s: explained.** 2.0 s is the ear's silence wait, about 0.45 s
  Parakeet's final, about 1.0 s the simulator's audio path (FIFO, ALSA, simulator): straight into
  the ear the same clip took 2.45 s (`timings.md`). At `--silence-ms 1000` the ear gives the final
  1.44 to 1.57 s after speech (`docs/EAR.md`). Whether 1 s cuts the operator off mid-thought needs
  real speech; synthetic clips have no pauses. Tap and release already end it at once.

## Rebuilds in a ten-minute session

36 scripted steps over 10 minutes on the fake server with the final build: deck swipes, a question
answered, an approval allowed and watched to its end, a failure opened and settled from Actions,
a snooze, the Working list, and a spoken message. Log: `docs/shots/gauntlet/session.tsv`.

- **22 rebuilds, 79 text updates.** All 22 came in steps that were a tap or double tap (21 and 1),
  none in the idle and watching steps. `patch` rebuilds only when the containers' shape changes,
  so each was a move between a text page, a list menu and a choice page: opening a card's menu,
  Actions or the approval list, and leaving them for a card, a Thread or a question.
- Swipes, the ticker, words while speaking, the countdown and every notice were text updates
  (16 swipes, 39 updates).
- Data rebuilds seen in the other walks: a card's menu growing a `Send` row when its thread
  finished under it (gone with the menu fix), and Working's time label on a five-minute mark
  (by design). A question opened from Now loads with its card, so it never repaints from
  `(loading...)`.
- None of the 22 can be a text update while menus are lists. Making a menu a text page with its
  own cursor would remove most of them; that is a design call for after the hardware timing in
  GO-LIVE's checks.

## Judgment calls, not changed

- **Long titles.** The card's first line and every strip cut the title. Recommend: on the card
  face, wrap the title to a second line when it does not fit and give the outcome one line less.
  The demo tag makes every dev title look worse than production ones (`06`).
- **Idle cards keep a two-space glyph,** so seen finished cards start indented (`07`). VISION
  fixes the glyph; recommend dropping the leading spaces on the card face only.
- **Actions' strip shows T3's raw status** (`completed`, `failed`) where every other strip shows
  a glyph (`08`). Recommend the glyph.
- **Working rounds elapsed time to 5 and 15 minute marks** (`15m` there, `20m` on the Thread).
  Deliberate, to spare list rebuilds. Keep.
- **A voice send from Actions or Quick reply lands back on that list,** not the Thread, while a
  tapped quick reply goes back to the Thread. Recommend landing on the Thread for both.
- **`mcp-elicitation` counts as an approval in `shell.ts` but as `other` in `feed.ts`.** Its card
  offers Allow and Deny, which T3 may refuse. Approvals get no polish by VISION; now a refusal at
  least says `Answer failed`.
- **State maps grow for the page's life** (`feeds`, `questions`, `suggestions`, `reads`). Small;
  a page rarely lives a day. Prune by the shell if it matters.
- **VISION lists Reader and Launch screens** that were replaced by Thread paging and T-3PO.

## Found in files I do not own

- The stale README and `app.json` (`min_app_version` 2.2.10, no `wss://` origin) I found at
  `7c7a8aa` were fixed by the go-live merge, `b042092`.
- `docs/GO-LIVE.md` step 14 promised `+ No project: T-3PO`. I changed that one line to `+ T-3PO`.
- `scripts/ear-sim-mic.ts`: with no `serve` running, the first hold hangs the simulator for
  good. `serve` itself survives the simulator closing the mic (retested in `fix/polish`); why
  mine had stopped is unknown. `AGENTS.md` now says so.

## Only real glasses can settle

1. A cold start mid-recording: does the glasses mic stay open? The simulator stops sending frames.
2. A 1 to 1.5 s silence wait with the operator's own speech: does it cut a pause mid-sentence?
3. How visible the rebuild on every menu open is, the cost the session above counts.
4. Plain hold against tap-then-hold on temple and ring (open since `g2-gotchas.md`).
5. Whether a card menu that closes under the operator's eyes (its thread started) reads as a
   glitch or as the HUD moving on.
