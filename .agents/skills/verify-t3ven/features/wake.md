# Wake phrases

Words that start with a wake phrase (`Hey T-3PO`, `T-3PO`, or the operator's own) go to T-3PO
from any screen, with the phrase taken off; everything else goes where the screen sends it. The
voice page's strip turns to `-> T-3PO` once the name is heard and before anything can send. The
phrases live with the gateway, the phone page edits them, and desk tools reach the same router
through the gateway's `POST /v1/say` and `desk/t3po-hook`. See `docs/WAKE.md`.

## Sub-features

- `wake-voice`: a hold on a thread's screen, then an addressed sentence: the strip turns from the thread to `-> T-3PO`, the words lose the phrase, a tap sends to T-3PO and never the thread.
- `wake-typed`: pocket's words field: typed words go to the thread as before; typed words with an address go to T-3PO.
- `wake-phrases`: the phone page's `Wake phrases` section lists the gateway's phrases, adds one and removes one.
- `wake-door`: the gateway's `POST /v1/say`, through the desk hook: addressed words go to T-3PO and paste nothing; anything else pastes as it came and sends nothing.
- `wake-undo`: after words reach T-3PO, the phone page's `Sent to T-3PO` row offers T-3PO's own Undo.

## How to get to it (user POV)

- Glasses: hold on any screen and start with "Hey T-3PO".
- Pocket: type "Hey T-3PO, ..." into the words field on any screen.
- Desk: Handy's transcription hook, or `desk/t3po-hook "Hey T-3PO, ..."` (`docs/WAKE.md`).
- Phone page: Settings, `Wake phrases`.

## Driving it with verify.ts

Run `bun scripts/verify.ts run wake wake-pocket wake-door`.

Preconditions:

- Fake scenario `working`. The fake serves the gateway's `/t3po/v1/wake` (`gateway/wake.ts`), so
  the app reads the phrases from it. `wake-door` starts its own gateway on the fake.
- `wake` needs the ear and the mic feeder, which it starts.

- **Before.** (`wake`) Open `rotate staging certs` from Working, `long_press`. The strip reads `steer -> infra: rotate staging certs  REC`.
- **The name heard.** The journey plays `ear/fixtures/hey-t3po-new-thread.wav`. The strip reads `-> T-3PO`, while recording when Moonshine's quick words carry the name (the transcript says which), else at the final.
- **Confirm.** `long_press_release`. The page reads `-> T-3PO`, the words start `start a new thread` with no phrase, then `Tap sends. Double tap cancels.`.
- **Send.** `click`. The server logs `message.dispatch on T-3PO: "start a new thread ...` and T-3PO's launch, and no `message.dispatch on rotate staging certs`.
- **Phrases.** (`wake-phrases`) The phone page's `Wake phrases` lists `Hey T-3PO` and `T-3PO`. Fill `Add a phrase` with `Hey Jarvis`, tap `Add`: the list shows it and the fake logs `wake set 3 phrases`.
- **Typed, no address.** (`wake-pocket`) On the thread, type `also check the staging certs`: the strip reads `steer -> infra: rotate staging certs`; `click` sends it to that thread.
- **Typed, addressed.** Type `Hey T-3PO, what is running?`: the page reads `-> T-3PO` / `what is running?`; `click` logs `message.dispatch on T-3PO: "what is running?"`.
- **The door.** (`wake-door`) The hook given `Dear Sam, ...` prints it back whole and nothing is dispatched for 2 s. Given `Hey T-3PO, start a new thread to fix the oauth redirect`, it prints nothing and the server logs the words on T-3PO and T-3PO's launch.
- **Undo.** (`wake-undo`) The phone page reads `Sent to T-3PO` / `Started: fix the oauth redirect`. `Undo`: the server logs `thread.stop` and `thread.archive on fix the oauth redirect`, and the glasses say `Undone`.

## Gotchas

- Moonshine's quick words do not always carry the name: in one run the partials read `83 p.o.` and `3PO:`, and the strip turned only at the final. The confirm page always shows the destination before a tap can send.
- The phone page's headings are upper-cased by CSS, so match them with `/i`.
- The ear mishears "oauth redirect" in the fixture (`OA3 direct`, `Noah 3 Direct`); assert on the destination, not those words.
