# Screen specs

What each screen shows and does. `docs/VISION.md` holds the grammar these follow. Mock-ups are
576x288 and ASCII. Copy in a mock-up is the copy to ship unless the simulator proves it wrong.
`bun scripts/sheet.ts` shoots every screen into `docs/shots/sheet/sheet.png`; look there first.

## Look

The rules every screen follows. The numbers live in `LOOK` and the layout constants in
`src/hud/page.ts`, and nowhere else.

- **Three bands.** The strip on top says where the operator is. The body is what they read. A
  hint at the bottom says what the gestures do, and only the voice page has one, because only
  there do the gestures change with the state.
- **Bright and dim.** What the operator reads and acts on is bright (`textColor` 4). The strip
  and the hint are dim (2) where the `Dim text looks dimmer` answer is on: pocket from the start,
  the G2 once the first-day check finds it. Until then the G2 draws every line bright. The page reads either way: the bands are placed, not coloured
  (`docs/ASSUMPTIONS.md`).
- **The rule** (`---` below) under the strip is a dim row of underscores, which the font draws
  dashed. Text, not a container border: a border stays lit when the page empties, and rest needs
  an empty page to be dark. It empties with the body.
- **Grid.** One text column from x 12 to about x 556. The strip is 0 to 36, its rule at 36, the
  hint 252 to 288. A body line is 27 px and wraps at 560 px, about 60 characters.
- **The strip.** Text on the left, a short aside at the right edge: a glyph, a count, a time, or a
  notice (`Sent`), which takes the aside's place for three seconds. A long strip cuts the title,
  never the aside.
- **Fixed shapes.** Containers never move or change style as their text changes, so every change
  within a screen is a text update in place. A page rebuild only comes with a new kind of screen.
  With menus painted as text, only a page with a different set of containers rebuilds: the voice
  page and the first-day check's brightness step, whose hint is a container of its own, on the
  way in and out, and a list or the pair screen. So a spoken message costs two rebuilds.
- **Menus.** A screen describes its rows once. While rebuilds count as slow (`hardware.rebuild` in
  the profile), the rows are lines of the body: `> ` marks the cursor's row and the rest are
  indented to line up. A swipe moves the cursor a row, a tap does its row, and the menu never
  outgrows the body, since the firmware would scroll an overflow itself. Rows past the room scroll
  to keep the cursor in view. With quick rebuilds the rows are a firmware list, as below.
- **A tap sends only what the operator moved the cursor onto.** A row that sends words to an
  agent (a reply, T3 Code's suggestion, `Merge it` and the other facts rows, a phrase) or takes
  back its work (`Undo`) is never under the cursor unless the operator swiped it there. So a menu
  starts on its first row that does not send. When the row under the cursor leaves, the cursor
  takes its place unless the row there sends, and then goes back to that start row. A row that
  arrives never moves another under the cursor: the cursor stays on its own row. A firmware list
  puts its highlight on the first row at every rebuild, so as a list the start row is drawn
  first. A menu the operator opened to send, Quick reply, has no other row, so it starts on its
  first. A question's choices and an approval's are answers, not sends: their screens are opened
  to answer.
- **Centred** text is for a state, not content: the base card alone.
- **No images.** A kind mark as an image tile was considered. It would redraw on every swipe, and
  an image tile costs 150 ms at best on glasses, so text stays.

## Now (home)

One thread at a time: the ones waiting for the operator, like T3 Code's sidebar shown a card at
a time. Working threads are not here.

    1/4  done 12m ago
    ----------------------------------------------
    + api: fix oauth redirect
    PR #12 checks pass  +120 -30  4 files

    Redirect loop fixed.
    The callback kept the old state param.
    12 auth tests pass.
    Ready for review.

- A card is one thread that has stopped and is not settled or snoozed: asking, waiting on an
  approval, failed, or finished. It shows the glyph, the project and title, how long ago it
  stopped, and the outcome: the reply's first lines the moment it stops, replaced in place by the
  turn's digest when the digest service sends it (`docs/DIGEST.md`): at most four lines of 40
  characters, outcome first. An old reply's `HUD:` block is its own digest. Nothing waits on the
  digest; with the service down, slow or Off the card keeps its first lines. A question card
  shows the question, still after the operator answered it, until the card leaves. A failure
  shows the error. So most cards never need opening.
- The card on screen and the next one are read, once per stop, so a swipe lands on a reply and
  not on `Loading...`. Only the next: a read per card in the deck would cost a request each.
- Facts: under the title, one line of what T3 Code's sidebar knows about the thread's PR: its
  number, its checks (`pass`, `fail`, `running`) or its state (`open`, `draft`, `merged`,
  `closed`), and the lines and files it changes. No PR, no line. The facts do not reorder the
  deck: checks change on CI's clock, and the card under the operator's eyes must not move.
- Order: questions, approvals, failed, finished unseen (`+`), then finished and already opened,
  each newest first. A card stays until the operator settles or snoozes it, or the thread
  starts working again.
- Strip: the position and the count, then what the card did and how long ago, in words that
  explain its glyph: `asked`, `asked for OK`, `failed`, `done` (`1/4  done 12m ago`). The
  connection shows at the right only when it is not live (`offline`, `connecting`).
- Swipe: the next or previous card. The deck goes round: on from the base card is the first
  card, and back from the first card is the base card. The body is one text container, so
  moving between cards is a text update, never a page rebuild.
- The card under the operator's eyes does not move when another thread stops. The count
  changes, and the new card is where the order puts it.
- Tap: the card's menu, its cursor on `Answer` or `Open`. Reply rows sit above it, one swipe up,
  five at most, in this order: T3 Code's suggested
  next message (`Send "commit this"`), then what the facts call for: `Merge it` when a finished
  thread's PR is open and green, `Fix the checks` when its checks fail. Each sends its words to
  the agent as they stand, which does the work. A row too long for its line shows whole on the
  voice confirm page first, so nothing goes out unread. T3 Code suggests nothing after a failure
  or an ask in prose, so those menus start at `Answer` or `Open`; `Talk` says anything. Then
  `Answer` for a question and `Open` otherwise, then `Talk`, `Snooze` and `Settle`. T-3PO's card
  keeps `Undo` above all of them. As a firmware list, `Answer` or `Open` is the first row and the
  rows that send come under it, since a list's highlight starts on its first row. Snooze offers
  `1 hour`, `3 hours` and `Tomorrow`. Settle and Snooze take the card away and show the next one. The menu lives only while its card is in the
  deck, so once words sent from it start the thread, the operator is back on Now.
- After the last card is the base card, centred: `All clear` when nothing waits, else
  `End of the deck`, and under it how many agents are working (`2 agents working`). Its strip is
  `Now`, or `3 waiting` past the last card. Before T3 answers it says `Connecting to T3`, or
  `Can't reach T3`, never `All clear`. Its menu is `Talk to T-3PO` and `Working`, a plain list of the working
  threads for when the operator wants to watch one or steer it.
- Hold: talk to T-3PO. Double tap: exit.

## Thread

    web: refactor billing                     > 4m
    ----------------------------------------------
    Edit src/billing/invoice.ts
    Run: pnpm test billing
    Read src/billing/tax.ts
    Edit src/billing/tax.ts

- Working: a ticker of the last activity lines, newest last, updated in place with no flicker.
- Not working: the facts line, then the reply, outcome first: the turn's digest once it came
  (else an old reply's `HUD:` block), a blank line, then the whole reply. An old reply's `NEXT:`
  lines never show. Scroll past the end to page through the full reply.
- Back through the conversation. The latest (the reply, or the ticker while it works) is the
  newest of a list of entries: each message sent to the agent, `You: ` for the operator's own and
  `From agent: ` for another agent's, and each turn's last reply with words in it. Tool lines and
  earlier replies of a turn are not entries. Swipe back pages back through an entry, then opens
  the entry before it on its first page; swipe on pages forward, then opens the next newer entry,
  and past the newest returns to the latest. Going back costs a swipe per entry; going on reads.
- Opening reads nothing more than before. The entries the thread's bounded window holds come
  with it; T3's history read fetches one older page only when the reader comes within two entries
  of the oldest held. Outrun it and the body says `Loading earlier...` until the entry lands in
  place. At the first message it says `Start of thread`. A read that failed says `Could not load
  earlier messages. Swipe back to try again.`, and a swipe back there asks again. The pages read
  drop when the thread leaves the stack.
- The entry on screen is held by its id: a reply that streams or lands, or a snapshot after a
  reconnect, never moves it.

      api: speed up the ledger export            2h 1/3 bob
      ----------------------------------------------
      PR 31 opened: Batch the ledger export queries.

- Strip: project and title, glyph, elapsed time. On an older entry the time is its age and its
  page, as `2h 1/3`, so it is never taken for the latest; the machine still shows. A long
  project is cut to its first word here as on Now, and T-3PO reads `T-3PO`, without the "No
  project" it lives in.
- A run that ends while the thread is on screen counts as seen, here and in T3 Code, as T3
  Code's own client does for the thread on screen.
- Tap: Decision if something is pending, otherwise Actions, which lead with `Latest` while the
  reader is on an older entry: it returns to the reply or the ticker. Hold: talk to this thread,
  which steers it if it is working. Double tap: back.

## Decision

    web: which migration first               ? 1/2
    ----------------------------------------------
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

    web: refactor billing                       >
    ----------------------------------------------
    > Talk
      Interrupt
      Quick reply
      Settle

- Only rows that apply: `Latest` first, only while the Thread screen under it reads an older
  entry; `Interrupt` only while working. The strip's aside is the thread's glyph.
- Quick reply opens at most five rows: T3 Code's suggested next message, in quotes, then what the
  facts call for, as on the card's menu, then the operator's own phrases, then Continue, Run
  the tests, Commit it, Explain briefly, Stop and summarize to fill. A tap sends it, and a reply
  too long for its row shows whole
  first. A phrase is a short message the operator said or typed on the glasses to two or more
  threads, with no digit, path or code in it. A tap on a row (a suggestion, a facts row, a default
  or a phrase) teaches nothing: those are words the app offered. Phrases the operator sends in the thread's situation (failed, finished, stopped,
  working) come first, then the rest by how often they are sent. Near duplicates show once:
  "commit", "commit it" and "Commit this" are one row. The phone page lists the phrases, removes
  one, and turns learning off, which forgets them. `docs/research/phrases.md` says why T3's
  history is not read for them.

## Voice

    steer -> web: refactor billing              REC
    ----------------------------------------------
    also add a test for the zero tax case


    Tap when done. Double tap cancels.

    steer -> web: refactor billing
    ----------------------------------------------
    Also add a test for the zero tax case.


    Tap sends. Double tap cancels.

- Hold starts it from any screen. The strip always shows where the words will go, and `REC` at
  its right while the mic is open (`...` while the ear writes the final text).
- The name starts it too, with no hold, where the mic can stay open (`openMic`) and the phone's
  `Listen for T-3PO while the display is awake` is on. While the display is awake, a peek
  included, and no take runs, the strip ends with a dot (`●`, as a phone marks a mic in use): the
  mic is open for the ear's wake mode. The G2 font has no microphone, and a dot the font skipped
  would hide an open mic, so the mark is the word `mic` until the first-day check's Glyphs answer
  says line 2, which ends with the dot, is whole.
  Speech that starts with a wake phrase opens the voice page for T-3PO with the speech already
  heard, the phrase taken off; it ends on a tap or silence and waits for a tap to send. Speech
  without the name changes nothing. Rest closes the mic and the mark goes. Never on the pair
  screen or under the first-day check. The dim hint at
  the bottom says what a tap and a double tap do now.
- There is always a tap path too, because a plain hold may not reach apps on real glasses:
  `Talk` is the first row of Actions and a row of a card's menu on Now, `Say it` a row of a
  question that takes words, and `Talk to T-3PO` the first row of the base card's menu.
- Words appear while the operator speaks. Recording ends on release, on a tap, or after about
  two seconds of silence, whichever comes first, and never runs past a minute. It never depends
  on the release event alone, which can go missing.
- The ear is given the operator's project names and thread titles as hints, so it spells them
  right.
- Tap sends. Double tap cancels. Hold again records over it. The confirm is the same text page
  as the listening one, not a list, so the final text lands as a text update in place.
- Send without confirming, a phone setting that is off by default, shows the final text with
  `Sends in 2` counting down, then sends it. A double tap cancels. A correction that changes the
  words starts the count again, so no words go out that showed for less than two seconds. Words
  to T-3PO always wait for a tap.
- Nothing heard, or only noise: it says so and sends nothing. A tap tries again.
- Destination: Thread sends to that thread, a question on Decision answers it. On Now, a card,
  its menu and its snooze choices send to its thread (answering its question when it asks one
  that takes words), and the base card sends to T-3PO.
- An address goes to T-3PO from any screen: words that start with a wake phrase (`Hey T-3PO`,
  `T-3PO`, or the operator's own, from the phone page) go to T-3PO with the phrase taken off. The
  strip turns to `-> T-3PO` once the words on screen carry the name, while listening or at the
  final, and the phrase leaves the words shown. Typed words follow the same rule. A name with
  nothing after it opens a take for T-3PO. `docs/WAKE.md` has the rule and its numbers.
- Steering: words sent to a working thread go into its running turn, the way a message typed
  into T3 Code mid-run does. An idle thread starts a new turn. Nothing is queued silently. The
  strip says which will happen before sending (`steer ->` or `->`), and the thread's ticker
  then shows the operator's own line (`You: also add a test`), so they can see it landed.
- T-3PO relays too. "Tell the billing thread to skip the migration" from the home screen
  steers that thread without opening it.
- Words go as said. Nothing is added to them on the glasses, pocket, the gateway or T-3PO, and no
  working agent is asked how to reply. The card's lines come from the digest service, for every
  turn, typed at the desk or spoken here.
- No ear configured: the page says `No ear. Set it up on your phone.` and nothing records.

## Rest

    3 waiting

- After a stretch with no input the glasses rest: nothing lit when all is clear, and only the
  count of waiting cards when some wait. `Count while resting` on the phone turns the count off.
- Rest is not a screen. The stack under it stays, so the operator wakes to exactly where they were.
- Peek: a thread that stops while the glasses rest shows one line for 5 s, `+ web: audit webhooks`,
  then they rest again. It paints the moment it starts and ends, as input does, never on the
  data pace, so it shows its full five seconds. A question (`?`) or a failure (`x`) peeks the same way. Stops in a burst
  show `3 new` instead, and the line stays 5 s from the last one.
- Tap or scroll at rest: wake only. Nothing acts on a screen the operator has not seen. Hold at
  rest: wake and talk at once, to where the screen they left sends words.
- During a peek: tap opens that thread's card on Now, hold talks to it, double tap rests again.
- Never rests on the voice screen, recording or confirming, nor on the pairing screen. A working
  thread's ticker the operator opened rests 4 times later than other screens.
- `Rest after` on the phone: 10 s, 30 s (the default), 1 min, 5 min, or never. Every timing lives
  in `REST` in `src/hud/rest.ts`.
- On a text screen, resting, peeking and waking are text updates in place, a menu painted as text
  included, its cursor where it was. A list menu rests and wakes with a rebuild, and the firmware
  puts its selection back on the first row, which is the menu's start row.

## T-3PO

The concierge. One pinned T3 thread with standing instructions: answer in at most five short
plain lines, start coding work as a worktree thread in the project the evidence favours, say
the title and project in two lines, and end its turn at once. Its whole reply is what the
screen shows; it asks the threads it launches for nothing about their reply. It never waits on the work:
Now shows the thread when it stops. It asks only when nothing points to a project. It relays
steers, queues "when it's done" follow-ups behind a running turn, and answers "what's running?"
in five lines. The app finds it or creates it on first use. Speaking on Now goes to T-3PO, so
there is no project picker on the glasses. Resetting T-3PO is a button on the phone page, and its
model and reasoning level are a setting there, kept on the T-3PO thread itself.

- Undo: when T-3PO's latest run launched a thread that is still working, `Undo` is the first row
  of its card's menu. Once that thread stops, the row goes: finished work is a card of its own,
  and Undo never archives it.
  It stops and archives that thread and goes back to Now. Saying "undo that" does the same.
  The strip says `Undone`, and T-3PO's card then reads `Undone: fix the oauth redirect` in place
  of the `Started:` its reply said, until T-3PO stops again. The card stays: settling T-3PO in
  T3 Code clears its pin, and pinning it again un-settles it.

## First-day check

    First-day check                         1/8 Hold
    ----------------------------------------------
    Hold the ring for a second, then let go.

    If the system menu opens instead, close it, then tap.

    Hold, or tap if a hold does nothing.

- Started from the phone page's Hardware card, over whatever screen is up. Never rests.
- Intro, then one step per guess: Hold (a hold, or a tap if nothing happens), Release (let go;
  3 s without it is no), Rebuild (six rebuilds timed as they land, a list and a text page in
  turn; a median of 250 ms or less is quick), Update (eight text updates; 150 ms or less is
  quick), Glyphs (`Is line 2 whole, like line 1?`, by tap), Brightness (`Do they look dimmer
  than this line?`, by tap), Swipe (three short swipes towards the next line, then three long
  ones; see below) and Mic (the mic held open a minute; 540 of 600 frames or more is yes). Then
  Done lists the answers.
- Swipe never names a direction, since a temple and the ring may disagree about which way is
  down. It groups the raw scroll events into swipes by a 300 ms quiet gap. The event the short
  swipes start with is next (`swipeNext`). Each short swipe sending one event and each long one
  two or more is yes for `swipeSteps`, anything else no. Fewer than six swipes, or short swipes
  that disagree, leave an answer unchanged, and the table says why. Taps while swiping are
  counted in the table and set nothing. It waits 1.5 s after the sixth swipe starts, or 45 s in all.
- It paints with every answer on, so a hold reaches it and line 2 keeps its accents. Its
  gestures skip settling (`src/surface/settle.ts`), so the swipe step counts every event.
- Done sends the answers to the phone, which sets the switches and shows `Last check`: a one-line
  summary and the table to paste into an issue. Double tap leaves at any step and saves nothing.

## Labs

- **Canvas** (`labs/canvas.html`). Own every pixel with four image tiles. Ships only if hardware
  update time allows.
- **Ear** (`labs/ear.html`). The ear alone on the glasses: words while you speak, then the final
  text, from the mic or a WAV, without the rest of the HUD.
- **Head gestures.** An idea not yet tried: no lab, no code. The plan: nod allows and shake
  denies on a Decision card, starting with a recorder so the operator can capture real IMU data.
  Thresholds tuned on guesses do not ship. The app never calls `imuControl`, and `events.ts`
  drops IMU frames, so the lab starts by subscribing to them.
