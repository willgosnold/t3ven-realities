# Gauntlet 2, 2026-12-08

The fourteen features merged today, used together as the operator will, at `41662d5`, then
merged with `e04666b` (no HUD suffix on sends). Three glasses sessions in simulator 0.9.5: the
fake's `all` scenario on the G2's own answers with text menus, the same with every answer flipped
on mid-session (lists, dim levels, accents, quick updates), and live demo threads on bob's T3
with my own ear and speech fed to the mic. Then pocket at 412x915 (a Pixel 8 Pro's width) and
1440x900, with touch, keys, the text field, the mic and Simulate's bad cases. Then bob's deployed
services, read only. Shots: `docs/shots/gauntlet-2/`.

The sessions were driven step by step through the journey `Driver`, so every screen is the page
the bridge was given, and `paints.txt` times every paint. In the first session, 144 gestures over
nine minutes made 340 text updates and 8 rebuilds: 4 for the two spoken messages (the voice page
has its own hint container) and 4 for cold starts. Text menus did what they promised.

## Defects fixed

Each has a test that failed before its fix, in its own commit.

| Defect | Evidence | Fix |
|---|---|---|
| With `Send without confirming` on, the ear's correction landed 1.3 s into the 2 s countdown and the corrected words went out 0.7 s later. The first fix restarted the count but not its timer (1.6 s). | Simulator paints, `?autosend=1` | A correction that changes the words starts a new countdown, timer included: shown 2.0 s (46.5 s to 48.5 s). |
| bob's notifier widget said `436 to look at` while the deck held one card. The Even app has never polled, and nothing left the outbox until it did, so the first poll would have been one card naming 436 threads, most settled long ago. | `services.sh status`, the gateway's deck | The outbox keeps one alert per thread and drops any whose thread no longer waits, before every poll and widget read. |
| The fake ran a queued turn with the plain reply script, so a fresh T-3PO, which queues the operator's first words behind its instructions turn, never started the work they asked for. | `t3po`, `t3po-undo` failed once the next fix landed | A queued turn runs its thread's own script. |
| The fake's T-3PO took its own standing instructions for a request and launched a thread, which is what had been passing `t3po` and `t3po-undo`. | fake log: two launches for one request | It ignores its instructions turn. |
| The fake left new threads never visited, so T-3PO's answers and the threads it launched finished with no `+` and sorted after every seen card (`15/21`). Live T3 stamps a read watermark on a thread's first message (Orchestrator `lastVisitedAt`); 57 agent-launched threads on bob, none unvisited. | shell probe, counts only | The fake stamps it too (`04` now reads `+ T-3PO`). |

Also, with no test: the phone's `Page rebuilds are quick` copy never said it switches menus
between firmware lists and text; flipped mid-session (`05`), a text menu became a list. The copy
now says so. The highlight landing on a `Send` row is a judgment call below. The notifier's
tests failed first on the missing `still` and `widget`, the API the fix adds.

For the harness: `j.reload()` cold starts the app mid-journey, `j.evaluate` drives a page
with no journey hand, and a new `recorder` journey drives the ear's `/record` page in pocket's
Chromium, writing to `.pocket/ear-data`, never the operator's corpus. `menus` now cold starts on
a card's menu and expects it back.

One flake: `voice-revise` once saw no correction within 5 s, then passed in the next three runs.
The ear drops a correction later than 1.5 s, so a slow Claude CLI turn shows up as no correction.

## Seams walked

- **Five reply rows from four sources.** The card's menu holds the reply rows, then Answer or
  Open, Talk, Snooze, Settle; T-3PO's card adds Undo on top; Quick reply fills from phrases and
  defaults. Order and the five-row cap hold.
- **A facts line beside a two-line title.** The title wraps, the facts line follows, the outcome
  keeps four lines.
- **A peek during a voice take.** The voice page never rests, so nothing peeks; the stop is a card
  when the take ends. A peek over a resting menu, live: `+ t3ven demo: ...`, then the menu on wake.
- **A correction arriving as the operator taps.** See the judgment call below.
- **Undo beside reply rows.** Undo leads; when the launch stops, the row goes and the cursor
  lands on the row now first (judgment call below).
- **Text menus resting.** Rest and wake are text updates; the cursor stays on its row.
- **A switch flipped mid-session.** Each takes effect on the next paint, no reload. The rebuild
  switch is the one that changes how menus work (defect above, judgment call below).
- **A cold start in the middle.** A reload on a card's menu and on an approval card's menu came
  back to the same screen, cursor on its first row.

## Judgment calls, decided

The operator decided each one. The rule under the first three is now in `docs/SPECS.md`: a tap
sends only what the operator moved the cursor onto.

- **A card's menu starts on a row that sends.** Tap, tap on a card sent its first reply row;
  with lists, every rebuild put the highlight back there (`05`). **Done:** the menu opens on
  `Answer` or `Open`, the rows that send above it, one swipe up. As a firmware list `Answer` or
  `Open` is drawn first and the rows that send come under it, since a rebuild's highlight lands on
  the first row. Quick reply still starts on its first row. Journeys `menus-sends` and
  `menus-sends-list`.
- **When the row under the cursor leaves, the cursor takes its place.** Undo went when T-3PO's
  launch stopped, and a tap meant for Undo sent the reply under it (`03`). **Done:** the cursor
  takes the place only of a row that does not send; else it goes to `Answer` or `Open`.
- **A row that arrives moves a row that sends under the cursor.** **Done, and held:** T3's
  suggestion landing after the menu opened leaves the cursor on `Open` as text, and `Open` first
  as a list; a tap then opens and sends nothing (`menus-sends`, `menus-sends-list`, on a fake
  scenario `late` whose suggestion comes 45 s after its run).
- **A correction that lands as the operator taps sends the corrected words.** It lands about
  1.0 to 1.3 s after the raw final (`01`, `02`), when a tap is likely. **Decided, not built:** the
  tap sends the corrected words. The correction is the ear's better answer, and sending the worse
  text on purpose helps nobody.
- **After Undo, T-3PO's card still says `Started: fix the oauth redirect`** under `Undone` (`04`).
  **Done, the fallback:** the card reads `Undone: fix the oauth redirect` until T-3PO stops again.
  Settling it was the first choice, but T3's `thread.settle` clears `pinnedAt` (the Orchestrator's
  settle case), so T-3PO would leave the operator's pinned threads, and pinning it again
  un-settles it, which would bring the card back.
- **The voice page rebuilds on the way in and out,** two flickers per spoken message, because its
  hint is a container of its own. **Decided: waits for glasses.** A row in `docs/ASSUMPTIONS.md`.
- **Learned phrases learn words the app offered:** T3's suggestion or `Merge it`, sent from its
  row to two threads, became "your" phrase on Quick reply. **Done:** only words the operator said
  or typed teach; a tap on any row, and a row's words confirmed on the voice page, teach nothing.
- **The countdown blinks back one second for a moment** when a correction lands. **Decided:
  waits for glasses.** A row in `docs/ASSUMPTIONS.md`.
- **A peek shows about 4.2 s, not 5:** its timer started with the stop, its paint waited out the
  1 s data pace. **Done:** a change of rest paints at once, as input does. On the fake at rest
  the peek measured 5.0 s both before and after, since nothing had painted in the second before
  the stop; the kernel test holds the rule.
- **An answered question's card reads `Loading...` for about a second** before it leaves, and a
  fast swipe showed `Loading...` on each card until its read landed. **Done:** an answered
  request keeps its questions, so the card keeps its text until it leaves; the next card is read
  ahead, one card only.
- **Pocket on the phone:** `Settings` was 36 px tall, under Android's 48 dp, and `Back to the
  HUD` sat only at the top of a 2690 px sheet (`07`). **Done:** `Settings` is 48 px, and `Back to
  the HUD` sticks to the top of the sheet; the `pocket` journey measures both.
- **`Reset T-3PO` on the phone page had no journey.** **Done:** `t3po-reset` on the fake.

## Superseded

`e04666b` dropped the HUD suffix; `feat/digest` owns reply rows. Each was found here, then left:

- A cold start on a card's menu or Quick reply lost the agent's `NEXT` rows; fixed, then reverted.
- T3's two-word suggestion repeated an agent row, live: `Send "push it"` under `Send "push it to origin"`.
- Learned phrases also learned the agent's rows sent to two threads (the general case is above).
- The `next` journey asserted the suffix on a sent row (`next.ts:22`), so it failed from `e04666b`
  until `feat/digest` rewrote it; it passes again, on both menu paths.

## Bob's services, read only

- `scripts/services.sh status`: ear, notifier, pocket and gateway all `active (running)`, from
  `~/Projects/t3ven-realities` at `41662d5`. Pocket and the gateway restarted at 12:46.
- The ear corrects with Claude Haiku (`--no-revise` is the switch; correction is on by default).
- Pocket answers HTTP 200 on `https://bob.tail3b824a.ts.net/t3ven/pocket.html`.
- The gateway's deck, with its secret: one card (a seen finish), `t3: live`, matching the HUD's
  own count of the live shell.
- The notifier: `436 to look at`, 436 alerts queued since 11:18 and no Even poll ever. Fixed above;
  bob runs the old code until the operator updates it.

## Not reachable without hardware

1. Whether two flickers per spoken message are visible on glasses, and whether a list's highlight
   jumping to its first row reads as a glitch.
2. How long the operator takes to tap after the final text, which decides how often a correction
   lands under the tap.
3. Every row of `docs/ASSUMPTIONS.md` still open; the first-day check asks six of them.
4. T-3PO live: in dev it runs on Opus in T3's scratch project and starts work in a real project of
   its choosing, outside the demo fence, so it was driven on the fake only.
5. The Even app's notify poll, which has never run against bob's notifier.
