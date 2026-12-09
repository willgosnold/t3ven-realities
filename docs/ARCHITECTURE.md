# Architecture

The HUD is one pure loop. Everything that happens is a `Msg`. `update(state, msg)` returns the
next `State` and a list of `Effect`s. `view(state)` returns the `Page` of the screen on top.
Drivers at the edge run the effects and report results back as more msgs.

    surface input -> Msg -> update -> State, Effects -> drivers -> T3, surface -> Msg
                                       State -> view -> Page -> surface.paint -> glasses or pocket

- `src/hud/` is pure, with no SDK or network imports. `state.ts` holds `State`, `Screen`,
  `Target`, `Msg`, `Effect` and the stack helpers `push`, `pop` and `replace`. `loop.ts` holds
  `update`, `view` and `activeProfile`. `page.ts` holds `Page`, `layout(page, profile)` (which
  enforces the profile's caps, 20 rows of 63 bytes and 999 bytes of text on the G2, and ASCII
  unless the glyphs answer is on), `grid(profile)` for the numbers screens wrap by, `patch` and
  `paceMs`. `shell.ts` holds the T3 shell and the `ATTENTION`
  table: glyphs and the order of Now's deck in one place, and `deck`, the cards Now shows and
  the phone counts. A new glyph is a new row. `rest.ts` holds rest: whether the glasses are
  lit, the peek, the rest page, and every rest timing in `REST`.
- `src/surface/` is the device. `surface.ts` is the port `startApp` takes: its kind (glasses or
  pocket), paint a `Page` with the active profile, input as msgs, how long each paint took, mic
  frames on `Streams` (16 kHz s16le mono), a store, a profile and exit. `profile.ts` holds a
  device's numbers and its `Hardware` answers as data. The kernel keeps the device with the
  phone's answers in `State.profile`; a `hardware` msg replaces them, so a switch changes the next
  page with no reload. `activeProfile(state)` is that profile, except under the first-day check,
  which paints with every answer on so it can see what the device really delivers. Answers never
  gate input: every gesture that arrives reaches the loop. Each surface's profile starts with
  its own answers, and the phone stores them per surface. `even/` drives the glasses:
  `events.ts` turns glasses events into msgs, `render.ts` paints with `patch`, and `bridge.ts`
  queues every bridge call, storage included, with a deadline. `pocket/` draws the same
  containers on a canvas in any browser, and turns a touch pad, keys, a mic button and a text
  field into the same msgs.
- `src/app/` is the edge that knows no device. `drivers.ts` runs effects, each on the client of
  the machine its thread lives on. `boot.ts` keeps one T3 client on the phone's session, the home
  machine's, reports live status to the phone, and saves the screen stack. `machines.ts` keeps a
  client per machine the home T3 links to, each on a session from a one-time credential the
  pocket service gets over the link (`tailnet/machines.ts`), and tags their shell items with the
  machine. The kernel keeps each machine's shell and merges them into the one the screens read
  (`mergeMachines`); a machine asleep leaves with a `machine.gone` msg.
  `start.ts` wires them to a surface. `src/main.ts` starts it on the Even surface, and
  `src/pocket.ts` (`pocket.html`) on pocket.
- Beside the HUD, each its own program on bob: `ear/` (speech to text, and the correction pass),
  `notify/` with `scripts/notify-watch.ts` (Even Hub notifications), `gateway/`, which holds
  the T3 protocol for `android/`, T-3PO for Android, and `digest/`, which writes each finished
  card's four lines from a read-only session (`docs/DIGEST.md`). The pocket service,
  `scripts/serve-dist.ts` (unit `t3ven-pocket`), does two jobs: it serves the built pages under
  `/t3ven`, and it issues T3 sessions to the operator's own pages over the tailnet
  (`tailnet/session.ts`), so the phone page and pocket need no pairing code there. It also lists
  the machines bob's T3 links to and gets a pairing credential from each (`tailnet/machines.ts`). The
  notifier, the gateway and the digest reuse `src/hud/shell.ts`'s `deck` and `waits`, so all of
  them count the same cards. A
  digest reaches the loop as a `digest` msg from the `digest.watch` driver
  (`src/digest/client.ts`); nothing waits on one.

## Rules the loop keeps

- `update` order: a `notice` shows its word in the strip's aside and returns at once, and so
  does `t3po.undone`, after it updates its slice, with `Undone` or `Nothing to undo`. Otherwise
  data msgs (`t3.*` and the rest of `slices`) update their slices. Screens whose `alive` is false
  are popped. Rest takes the msg next and keeps a gesture that only wakes the glasses. A scroll
  on a menu moves the cursor and stops there. A `typed` msg goes where a hold would send words.
  Otherwise the top screen's `update` takes the msg, or returns nothing for the default: `double`
  pops, and exits at the root, and `hold.start` talks to the screen's `talksTo` (T-3PO when a
  screen has none, nowhere when it returns null). Then the cursor follows its row, and the top
  screen's new `wants` are issued.
- Voice: `talk(state, to)` starts a take in `State.voice` and pushes the voice screen. While it
  records, the screen wants `voice.listen`, whose driver (`src/app/voice.ts`) holds the mic and
  the ear's session, so every way off the screen closes both. Only transcripts enter `update`.
- A menu row carries a `Target`. A tap carries the target of the row on the page that was on
  the glasses, never a lookup in newer data. Put everything the action needs in the target.
- A screen with rows returns `{ kind: "menu", items, detail? }`, and `layout(page, profile)`
  paints it as a firmware list or as text (`menusOf` in `src/surface/profile.ts`). The kernel owns
  a text menu's cursor in `State.cursor`: a scroll on a menu moves it before the screen hears of
  it, `view` puts it on the page, and it follows its row when rows change. The surface resolves a
  tap with `targetAt`: the list's highlighted row, or the row under the cursor.
- `wants(state, screen)` lists the effects a screen needs while on top. Each one is issued once,
  when it first appears, and cancelled with `{ type: "cancel", effect }` when it stops appearing,
  because the screen left the top or its data changed. While the glasses rest, the top screen
  wants nothing, so its clock, feeds and visits stop until it is on screen again. So a subscription is one line:
  `wants: (state, s) => [{ type: "t3.subscribeThread", threadId: s.threadId }]`. Actions go out
  from `update`.
- Input, and a notice saying how a send landed, paint at once. Data paints at most every 300 ms,
  once a second when the update answer is off, and a data paint that would rebuild waits 2 s after
  the last paint when the rebuild answer is off (`paceMs` in `page.ts`). `patch` sends `textContainerUpgrade`
  when only text changed (about 59 ms on glasses) and `rebuildPageContainer` otherwise (slow,
  flickers). Keep a screen's structure stable while its data moves: change text, not rows.
  `bun scripts/sim.ts up --path /dev/bridge-log.html` runs the app with each call logged to the
  console, to prove it.
- Keep every union and table in alphabetical order, so parallel branches touch different lines.
- `src/hud/open.ts` decides where a tap on a thread leads (`openThread` from a list, `tapThread`
  on the thread itself). Screens call it and never route by hand. A screen that shows a thread
  wants `seeing(t)`, the visit that keeps T3 Code's unseen mark in step with what is on screen.
- Words from the glasses, to a thread, T-3PO or a question, go out as one `say` effect with a
  `Destination`. Its driver sends the words as said and reports `Steered`, `Started` or
  `Queued`. `talk(state, to)` in `src/hud/open.ts` starts voice for a destination,
  `confirm(state, to, text)` puts words the operator did not say on the same confirm page, and
  `destinationLabel(state, to)` names the destination. A `typed` msg, words from pocket's
  text field, goes where a hold on the same screen would send words and waits on the same
  confirm page.
- An action says it was taken with `notify(step, "Sent")` from `src/hud/notice.ts`: one word in
  the strip's aside for 3 s, wherever the operator lands. A driver reports a failure the same way
  by dispatching `{ type: "notice", text: "Send failed" }`.

## Add a screen

1. Add a member to `Screen` in `src/hud/state.ts`: `| { kind: "reader"; threadId: ThreadId }`.
2. Create `src/hud/screens/reader.ts` with `export const reader: ScreenModule<Reader> = { view,
   update }`, plus `alive` and `wants` if it needs them. `src/hud/screens/thread.ts` uses all four.
3. Import it and add `reader,` to the table in `src/hud/screens/index.ts`. Typecheck insists.
4. Open it from another screen's `update` with `push(state, { kind: "reader", threadId })`. For a
   list row that opens it, add a member to `Target` and put it on the row.
5. Test it through `update` and `view` in `src/hud/screens/reader.test.ts`, like `loop.test.ts`.

## Add an effect and its driver

1. Add a member to `Effect` in `src/hud/state.ts`: `| { type: "t3.settle"; threadId }`.
2. Add a `"t3.settle"` entry to `createDrivers` in `src/app/drivers.ts`. Typecheck insists. The
   driver uses `ctx.client`, or the device through `ctx.mic` and `ctx.exit`, and reports back
   with `ctx.dispatch(msg)`.
3. For a result, add a member to `Msg`. Store it in a new `State` field, set in `initialState`
   and in the `slices` switch in `src/hud/loop.ts`, or handle it in a screen's `update`.
4. Return the effect from a screen's `update` or `wants`. Test that it is returned.
5. If the driver keeps running (a subscription, a timer), pass its stop to `keep(effect, stop)`.
   The `cancel` driver calls it when the kernel cancels the want. Return it from `wants`, never
   from `update`, since only wants get cancelled.
6. For mic frames, call `ctx.streams.audio.subscribe(fn)` in the driver and `keep` the function
   it returns. Frames never go through `update`.

## Add a lab page

1. Copy `labs/pages.html` to `labs/<name>.html` and point its script at `/src/labs/<name>/main.ts`.
2. In that file, paint pages with `createRenderer` as `src/labs/pages/main.ts` does, or run the
   whole HUD with `const app = await startApp(await evenSurface(log))` and use `app.dispatch`,
   `app.streams` and `app.surface`.
3. Open it with `bun scripts/sim.ts up --path /labs/<name>.html`. Leave `vite.config.ts` alone.

## Add a device

1. Write its `Profile` in `src/surface/profile.ts`: screen, byte caps, line and row metrics,
   glyph advances, gestures, and its `hardware` answers. Guesses get a row in
   `docs/ASSUMPTIONS.md`, and a guess code can act on gets a `Hardware` field and a check step.
2. Implement `Surface` in `src/surface/<device>/`. Resolve a list tap to the target of the row
   that was on screen, as `targetAt` does, and pass on every gesture the device sends: the
   profile's `gestures` describes the device and filters nothing (answers never gate input).
   Only pocket's Simulate drops gestures, on purpose.
3. Add an entry page that calls `startApp(surface)`. Prove it with screenshots beside the
   simulator's, as `bun scripts/pocket.ts pair` makes for pocket.
