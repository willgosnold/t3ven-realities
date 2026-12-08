# Screen specs

What each screen shows and does. `docs/VISION.md` holds the grammar these follow. Mock-ups are
576x288 and ASCII. Copy in a mock-up is the copy to ship unless the simulator proves it wrong.

## Now (home)

    ?1 +2 >1                              live
    * T-3PO
    ? web: which migration first
    + api: fix oauth redirect
    + docs: update readme
    > web: refactor billing  15m
      infra: bump node

- Strip: counts by glyph, then connection state. `All clear` replaces the counts when nothing
  is asking, failed or finished unseen.
- Row: glyph, short project name, title, and elapsed time for a working thread. A long project
  name shows its first word. The title gives way first, so the time always shows.
- Elapsed time moves in steps (5m, 10m, 15m, 30m, 45m, then hours) and only on the five-minute
  marks of the clock, because every change to a list is a rebuild that flickers.
- `+` means finished with a result the operator has not opened, and `x` a failure they have not
  opened. Opening the thread clears either, here and in T3 Code itself, so the two stay in step.
- Order: T-3PO pinned first, then questions, approvals, failed, finished unseen, working, the
  rest by recency.
- Past 20 threads, the 19 most urgent show and the last row says `... more`.
- Tap a `?` row: straight to its question. Tap any other row: Thread.
- Hold: talk to T-3PO. Double tap: exit.

## Thread

    web: refactor billing               > 4m
    Edit src/billing/invoice.ts
    Run: pnpm test billing
    Read src/billing/tax.ts
    Edit src/billing/tax.ts

- Working: a ticker of the last activity lines, newest last, updated in place with no flicker.
- Not working: the reply, outcome first. If the reply has a `HUD:` block, show that block first.
  Scroll past the end to page through the full reply.
- Strip: project and title, glyph, elapsed time.
- Tap: Decision if something is pending, otherwise Actions. Hold: talk to this thread, which
  steers it if it is working. Double tap: back.

## Decision

    web: which migration first           ? 1/2
    Squash the two migrations, or keep
    them separate?

    > Squash
      Keep separate

- The question on top, its choices in a list below. If the question is cut, add `Show all`.
- Tap chooses. The card acknowledges at once (`Sent`), without waiting for the server.
- Hold: answer by voice, in your own words.
- After an answer: go to the next thread that is asking. If there is none, go back to where
  the operator came from. Double tap leaves the question pending and goes to Thread.
- A request that vanishes or changes while on screen is never answered. The card falls back.
- Approvals are rare for this operator and get no design work: the thread says an approval is
  pending, a tap opens a plain list (Allow, Allow for session, Deny), and that is all.

## Actions

    web: refactor billing
    > Interrupt
      Quick reply
      Read full reply
      Settle

- At most five rows. Only rows that apply: `Interrupt` only while working.
- Quick reply opens a short list: Continue, Run the tests, Commit it, Explain briefly, Stop and
  summarize. A tap sends it.

## Voice

    REC  -> web: refactor billing
    also add a test for the zero tax
    case

    ->  web: refactor billing
    Also add a test for the zero tax case.

    > Send
      Cancel

- Hold starts it from any screen. The strip always shows where the words will go.
- There is always a tap path too, because a plain hold may not reach apps on real glasses:
  `Talk` is the first row of Actions, and tapping T-3PO's row on Now starts listening, unless
  T-3PO has something unseen, in which case the tap opens it.
- Words appear while the operator speaks. Recording ends on release, on a tap, or after about
  two seconds of silence, whichever comes first, and never runs past a minute. It never depends
  on the release event alone, which can go missing.
- The ear is given the operator's project names and thread titles as hints, so it spells them
  right.
- Tap sends. Double tap cancels. Hold again records over it.
- Destination: Thread sends to that thread, a question on Decision answers it, Now sends to
  T-3PO.
- Steering: words sent to a working thread go into its running turn, the way a message typed
  into T3 Code mid-run does. An idle thread starts a new turn. Nothing is queued silently. The
  strip says which will happen before sending (`steer ->` or `->`), and the thread's ticker
  then shows the operator's own line (`you: also add a test`), so they can see it landed.
- T-3PO relays too. "Tell the billing thread to skip the migration" from the home screen
  steers that thread without opening it.
- Every message sent from the glasses carries a short hidden suffix asking for a `HUD:` block
  of at most four plain lines.
- No ear configured: the strip says `No ear. Set it up on your phone.` and nothing records.

## T-3PO

The concierge. One pinned T3 thread with standing instructions: answer in at most five short
plain lines, start coding work as worktree threads in the right project, wait for them, and
report the outcome in a `HUD:` block. The app finds it or creates it on first use. Speaking on
Now goes to T-3PO, so there is no project picker on the glasses. Resetting T-3PO is a button on
the phone page.

## Labs

- **Canvas.** Own every pixel with four image tiles. Ships only if hardware update time allows.
- **Head gestures.** Nod allows and shake denies on a Decision card. Starts with a recorder so
  the operator can capture real IMU data. Thresholds tuned on guesses do not ship.
