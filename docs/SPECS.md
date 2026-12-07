# Screen specs

What each screen shows and does. `docs/VISION.md` holds the grammar these follow. Mock-ups are
576x288 and ASCII. Copy in a mock-up is the copy to ship unless the simulator proves it wrong.

## Now (home)

    !1 ?1 >2                              live
    * Jarvis
    ! api: fix oauth redirect
    ? web: which migration first
    > web: refactor billing              4m
      docs: update readme

- Strip: counts by glyph, then connection state. `All clear` replaces the counts when nothing
  needs the operator.
- Row: glyph, short project name, title, and elapsed time for a working thread.
- Order: Jarvis pinned first, then approvals, questions, working, failed, the rest by recency.
- Tap a `!` or `?` row: straight to its Decision card. Tap any other row: Thread.
- Hold: talk to Jarvis. Double tap: exit.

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

    api: fix oauth redirect            ! command
    Run:
    pnpm db:migrate --env staging

    > Allow
      Allow for session
      Deny

    web: which migration first           ? 1/2
    Squash the two migrations, or keep
    them separate?

    > Squash
      Keep separate

- Detail on top: the real command, or the file and the first lines of the change, or the
  question. A list of choices below takes the input. If the detail is cut, add `Show all`.
- Tap chooses. The card acknowledges at once (`Allowed`), without waiting for the server.
- Hold on a question: answer by voice.
- After a choice: go to the next thread that needs the operator. If there is none, go back to
  where they came from. Double tap leaves the request pending and goes to Thread.
- A request that vanishes or changes while on screen is never answered. The card falls back.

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
- Words appear while the operator speaks. Release ends recording and shows the final text.
- Tap sends. Double tap cancels. Hold again records over it.
- Destination: Thread sends to that thread, a question on Decision answers it, Now sends to
  Jarvis.
- Every message sent from the glasses carries a short hidden suffix asking for a `HUD:` block
  of at most four plain lines.
- No ear configured: the strip says `No ear. Set it up on your phone.` and nothing records.

## Jarvis

The concierge. One pinned T3 thread with standing instructions: answer in at most five short
plain lines, start coding work as worktree threads in the right project, wait for them, and
report the outcome in a `HUD:` block. The app finds it or creates it on first use. Speaking on
Now goes to Jarvis, so there is no project picker on the glasses. Resetting Jarvis is a button on
the phone page.

## Labs

- **Canvas.** Own every pixel with four image tiles. Ships only if hardware update time allows.
- **Head gestures.** Nod allows and shake denies on a Decision card. Starts with a recorder so
  the operator can capture real IMU data. Thresholds tuned on guesses do not ship.
