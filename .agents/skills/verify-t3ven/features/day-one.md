# First-day check and the hardware switches

Every guess about the glasses the code can act on is a switch on the phone page's Hardware card,
starting from the surface's own answers (the G2 pessimistic where that matters, pocket all true)
and stored per surface. The first-day check, started from that card, walks
the glasses through one step per guess, finds the answers and sets the switches, and the phone
shows a table to paste into an issue. Pocket's Settings also has a Simulate group that makes
pocket behave like the bad case of a guess.

## Sub-features

- `switches`: the nine Hardware switches on the phone page, each with one sentence.
- `check-sim`: the check in the simulator, where holds and releases arrive and paints are quick.
- `check-pocket`: the check in pocket with two bad cases simulated, which it finds.
- `report`: the phone's Last check summary and the table to copy.
- `hold-off`: the hold switch off. The phone's Rest after row and pocket's pad offer no hold and
  point at the `Talk` rows; Talk opens the voice page, whose hint says tap; a real hold still talks.

## How to get to it (user POV)

- Phone page (or pocket's Settings) > Hardware > Run the check; then the glasses.
- Pocket's Settings > Simulate: Repeat swipes, Drop holds, Drop releases, Delay rebuilds, Delay text updates.

## Driving it with verify.ts

    bun scripts/verify.ts run day-one          # the simulator
    bun scripts/verify.ts run day-one-pocket   # pocket, releases dropped and rebuilds 1 s late
    bun scripts/verify.ts run hold-off hold-off-list   # the hold switch off, menus as text, then as lists

Preconditions:

- The ear's models: `day-one` is an ear journey so the simulator's mic feeder runs during the hold.
- Chromium's headless shell, for `day-one-pocket` (see `pocket.md`).

- **Start.** Phone `Run the check`: the glasses show `First-day check` and `Eight steps, about two minutes`. Shot `check-intro`.
- **Hold.** `click`: `1/8 Hold`. `long_press`: `2/8 Release`, `long_press_release`: `3/8 Rebuild`. Shots `check-hold`, `check-rebuild`.
- **Timings.** No input: `4/8 Update`, then `5/8 Glyphs` within 15 s.
- **Answers.** Choose `Yes, line 2 is whole`, then `Yes, dimmer`. Shots `check-glyphs`, `check-levels`.
- **Swipe.** `7/8 Swipe`, `Swipe towards the next line`. Shot `check-swipe`. Three `down`s, one event each: `Now three long swipes`. Then three long swipes: in the simulator `j.burst("down", 3, 80)`, three events 80 ms apart; in pocket `j.drag(-190)`, three pad steps. Done says `Swipe as Even yes   Long swipe further yes`.
- **Mic.** `8/8 Mic`: the mic held open a minute while the operator talks, `N of 600 frames so far`. Shot `check-mic`. In the simulator the journey plays `run-tests-commit.wav` every 4.5 s, since the simulator sends no frames for silence (a minute of quiet counted 0). Even with speech it passed on 414 of 600 frames, about 70% of real time, so in the simulator Done says `Open mic no`. Pocket's fake mic sends a tone all along: `Open mic yes`.
- **Done.** `Hold yes   Release yes   Rebuild quick yes` in the simulator; `Release no ... Rebuild quick no` in pocket. Shot `check-done`.
- **Phone.** `Last check` names each answer (`Letting go arrives: no.`). Shot `phone-switches-set`.

`hold-off` and `hold-off-list` (fake `working`, an ear journey so the hold is safe):

- **Switch.** Rest after says `A hold talks at once.`; toggle `Hold reaches the app` off and it
  says `A tap wakes them. Then Talk, on a card's menu, talks.` Shots `phone-hold-off`, `phone-rest-after-talk`.
- **Talk row.** Working, `rotate staging certs`, `click`, choose `Talk`: `steer -> ... REC` and
  `Tap when done. Double tap cancels.`, with no `hold` on the page. Shot `voice-by-talk-row`.
- **A hold still talks.** Back on the thread, `long_press`: `steer -> ... REC`. Shot `hold-still-talks`.

## Gotchas

- `hold` changes only what the copy offers: a hold that arrives always talks. No glasses hint
  offers a hold with the switch on either, so the glasses look the same both ways; the phone
  and pocket's pad change.
- Bridge storage does not survive a simulator restart, so each run starts on the G2's own answers.
- Pocket's hold is press and release in one (`pocket.ts input hold=1200`), so its
  `long_press_release` does nothing; with Drop releases on, the release step waits its 3 s.
- The simulator draws accents and dims level 2, so its answers are yes. Real glasses may differ:
  that is the point of running it there.
- The table says `on the G2 glasses` for the simulator too: both run the Even surface.
- The simulator sends one event per `down`, so its long swipes are the rig's bursts. What the
  glasses send for a long swipe is what the step is for. The check sees every event raw: its
  gestures skip `settle` in `startApp`.
