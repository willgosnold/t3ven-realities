# t3ven-realities feature map

The maintained source for verifying what the operator sees and does. Read the index, then use
the feature's file as the recipe. `docs/SPECS.md` says what each screen should do; this map says
how to prove it does.

## Baseline

- Every journey runs on the fake T3 (`scripts/fake-t3.ts`) in this checkout's simulator, or in
  pocket on headless Chromium when the journey says `surface: "pocket"`, which
  `bun scripts/verify.ts run <journey>` starts and stops. Nothing touches the real server.
- Each surface starts on its own profile's hardware answers; no journey needs to set one.
- The app starts on the dev session the fake answers, except where a journey says `?dev=0`.
- Bridge storage does not survive a simulator restart, so each journey starts with no saved
  screen, no learned phrases and default phone settings.
- Ear journeys need the ear's models in `~/.cache/t3ven-ear` (570 MB on first run). Their ear
  keeps its data in `.sim/ear-data` (pocket's in `.pocket/ear-data`), never the deployed ear's,
  and knows the journey's `lexicon` or none. A pocket journey with a `lexicon` starts its ear
  fresh: no edits, no recordings, nothing learned from a voice.

## Conventions

- Gestures are the simulator's: `click` is a tap, `double_click` a double tap, `up`/`down` a
  swipe, `long_press`/`long_press_release` a hold. By hand: `bun scripts/sim.ts input <gesture>`.
- Screens are quoted as the page text the journey matches. A menu shows one row per line, as a
  list or as text, without the cursor's `> `.
- Each journey's evidence lands in `.sim/evidence/<journey>/`; see the skill's Evidence section.
- A feature with no passing journey says why under Gotchas. A path a journey skips is not proven
  by another path.

## Feature file contract

An H1, one paragraph of what the operator sees, then four H2s in this order: `Sub-features`
(short ids), `How to get to it (user POV)`, `Driving it with verify.ts` (the journey command,
`Preconditions:`, then one bullet per step pairing the gesture with what the glasses or the
server show), and `Gotchas`.

## Features

- [Now deck](now.md): the cards that wait, in order, swiping, the base card and Working.
- [A card and its menu](card.md): the PR facts line, T3 Code's suggestion, Merge it, Fix the checks, Snooze, Settle.
- [The digest](digest.md): a card's first lines, then the digest service's four lines; and the card with the service down.
- [Models](models.md): the phone page's Models section changes the ear's correction and the digest's model.
- [Menus as text](menus.md): the cursor, rest over a menu, no rebuilds, and both paint paths.
- [Swipes settle](settle.md): a burst of scroll events is one step or several by the hardware answer, the way round can turn, and pocket's Repeat swipes.
- [Thread](thread.md): the live ticker, Interrupt, the reply outcome first and paged, and reading back through the conversation.
- [Questions and approvals](decide.md): answer a question from its choices; allow a command.
- [Actions and Quick reply](actions.md): the Actions list, Quick reply, learned phrases.
- [Voice](voice.md): hold, words while speaking, the ear's correction, confirm, steer a running turn.
- [T-3PO](t3po.md): talk on the base card; the concierge thread is made and gets the words; Undo;
  its model on the phone page.
- [Wake phrases](wake.md): "Hey T-3PO" first sends the rest to T-3PO from any screen, typed or said; the phone page's list; the gateway's door and the desk hook; Undo.
- [The open ear](open-ear.md): where the mic can stay open, the awake display hears "Hey T-3PO" with no hold; `ear` on the strip; rest closes it.
- [Rest and peek](rest.md): the glasses go dark, a stop peeks, a tap opens its card.
- [Machines](machines.md): one deck from every T3 server bob links to; a send lands on the card's machine; a machine asleep and back.
- [Pairing and the phone page](pairing.md): over the tailnet, nothing to pair; else a code; the phone page's settings.
- [Notifications](notify.md): the notifier's card for the Even app's poll, and its widget.
- [Services follow T3](services.md): the notifier, the digest and the gateway follow T3 to a new port; the phone page names one that lost T3.
- [Pocket](pocket.md): the same HUD in a phone browser, with typed words.
- [First-day check](day-one.md): the Hardware switches, the check that sets them, pocket's Simulate.
- [T-3PO for Android](android.md): the phone app's cards and talk sheet, and the gateway; on an emulator, not `verify.ts`.
- [The ear's recorder](recorder.md): the operator reads sentences into the ear's corpus at `/record`: the starter round, and "Your words".
- [The demo film](demo.md): the five-second story `scripts/demo-overlay.ts` lays over a clip, filmed at 30 fps with each gesture's time.
- [Words](words.md): the lexicon on the phone page (pin, remove, add with sounds-like spellings, where each fact came from), a lexicon word spelled right on the voice page, and a "Your words" round teaching it.

## Owed

Nothing. The second ear's correction pass is in [Voice](voice.md) (`voice-revise`).
