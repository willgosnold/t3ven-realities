# First-day check and the hardware switches

Every guess about the glasses the code can act on is a switch on the phone page's Hardware card,
starting from the surface's own answers (the G2 pessimistic where that matters, pocket all true)
and stored per surface. The first-day check, started from that card, walks
the glasses through one step per guess, finds the answers and sets the switches, and the phone
shows a table to paste into an issue. Pocket's Settings also has a Simulate group that makes
pocket behave like the bad case of a guess.

## Sub-features

- `switches`: the six Hardware switches on the phone page, each with one sentence.
- `check-sim`: the check in the simulator, where holds and releases arrive and paints are quick.
- `check-pocket`: the check in pocket with two bad cases simulated, which it finds.
- `report`: the phone's Last check summary and the table to copy.

## How to get to it (user POV)

- Phone page (or pocket's Settings) > Hardware > Run the check; then the glasses.
- Pocket's Settings > Simulate: Drop holds, Drop releases, Delay rebuilds, Delay text updates.

## Driving it with verify.ts

    bun scripts/verify.ts run day-one          # the simulator
    bun scripts/verify.ts run day-one-pocket   # pocket, releases dropped and rebuilds 1 s late

Preconditions:

- The ear's models: `day-one` is an ear journey so the simulator's mic feeder runs during the hold.
- Chromium's headless shell, for `day-one-pocket` (see `pocket.md`).

- **Start.** Phone `Run the check`: the glasses show `First-day check` and `Six steps, about a minute`. Shot `check-intro`.
- **Hold.** `click`: `1/6 Hold`. `long_press`: `2/6 Release`, `long_press_release`: `3/6 Rebuild`. Shots `check-hold`, `check-rebuild`.
- **Timings.** No input: `4/6 Update`, then `5/6 Glyphs` within 15 s.
- **Answers.** Choose `Yes, line 2 is whole`, then `Yes, dimmer`. Shots `check-glyphs`, `check-levels`.
- **Done.** `Hold yes   Release yes   Rebuild quick yes` in the simulator; `Release no ... Rebuild quick no` in pocket. Shot `check-done`.
- **Phone.** `Last check` names each answer (`Letting go arrives: no.`). Shot `phone-switches-set`.

## Gotchas

- `hold` changes nothing the app does: a hold that arrives always talks. Its switch only records
  what the check found, for the copy and the table.
- Bridge storage does not survive a simulator restart, so each run starts on the G2's own answers.
- Pocket's hold is press and release in one (`pocket.ts input hold=1200`), so its
  `long_press_release` does nothing; with Drop releases on, the release step waits its 3 s.
- The simulator draws accents and dims level 2, so its answers are yes. Real glasses may differ:
  that is the point of running it there.
- The table says `on the G2 glasses` for the simulator too: both run the Even surface.
