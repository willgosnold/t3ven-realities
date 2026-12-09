# T-3PO

T-3PO is the concierge thread. Speaking on the base card goes to it. The app finds it or makes
it on first use (in T3's `No project`, tagged and pinned), sends the words, and its reply comes
back as a card. Its card offers `Undo` while a thread it launched still works.

## Sub-features

- `t3po-talk`: `Talk to T-3PO` on the base card's menu, and a hold on the base card.
- `t3po-create`: the first use launches `T-3PO` in `No project`, tags it and pins it.
- `t3po-send`: the words go to T-3PO after a tap; they never send themselves.
- `t3po-card`: its reply is a card on Now, named `T-3PO` without a project.
- `t3po-undo`: `Undo` leads its card's menu while its launch still works; a tap stops and archives it.
- `t3po-machines`: words that name another machine start the work there; the reply and the new card name it, and Undo takes it back there.
- `t3po-model`: the phone page's `T-3PO model` row shows the model T-3PO's thread has; `Change` lists the server's models and switches the thread, or starts T-3PO on the pick.

## How to get to it (user POV)

- On the base card, tap and choose `Talk to T-3PO`, or hold.
- Its model: the phone page, Settings, `T-3PO model`, `Change`.

## Driving it with verify.ts

Run `bun scripts/verify.ts run t3po t3po-undo t3po-model t3po-reset t3po-machines`.

Preconditions:

- Fake scenario `working`, so Now is the base card. No T-3PO exists yet.
- The ear and the mic feeder, which the journeys start.

- **Talk.** Base card `click`, choose `Talk to T-3PO`. The strip reads `-> T-3PO`.
- **Speak.** The journey plays `ear/fixtures/new-thread-oauth.wav`. The page reads `Tap sends. Double tap cancels.`.
- **Send.** `click`. The server logs `launch T-3PO in proj-scratch`, `thread.pin on T-3PO`, and `message.dispatch on T-3PO: "Start a new thread ...`.
- **It launches.** The fake's T-3PO logs `launch fix the oauth redirect in proj-web by T-3PO` once, for the words, as its `t3_thread_launch` would.
- **Its card.** `double_click`. Now shows `1/1  done` and `+ T-3PO` with `Started: fix the oauth redirect` / `in web`.
- **Undo row.** (`t3po-undo`) Tap T-3PO's card. The menu is `Undo`, `Open`, `Talk`, `Snooze`, `Settle`, the cursor on `Open`.
- **Undo.** Choose `Undo` (one swipe up). A page says `Undoing`, the server logs `thread.stop` and `thread.archive on fix the oauth redirect`, then `Undone`, and the card reads `Undone: fix the oauth redirect`, no `Started`.
- **Model row.** (`t3po-model`, no ear) The phone page reads `No T-3PO yet. It starts on Claude Opus 5.5, Medium.`
- **Start on a pick.** `Change`, pick `Model` and `Reasoning`, `Start T-3PO on it`. The server logs `launch T-3PO in proj-scratch on {...claude-sonnet-5-5...low...}` and the row reads `Claude Sonnet 5.5, Low`, from the shell.
- **Switch provider.** `Change`, GPT-6.1 Terra, High, `Use this model`. The server logs `provider.switch on T-3PO`; the row reads `GPT-6.1 Terra, High`. A new level on the same model logs `thread.model-selection.set`.
- **Reset.** (`t3po-reset`, no ear) Start T-3PO on Claude Sonnet 5.5, Low from `Change`. `Reset` asks `Tap again`, and nothing is launched or archived until it is tapped. `Tap again`: the server logs `launch T-3PO in proj-scratch on {...claude-sonnet-5-5...low...}` and `thread.archive on T-3PO`, the button says `Done`, and the model row still reads `Claude Sonnet 5.5, Low`.
- **Another machine.** (`t3po-machines`, the ear, a second fake as `elitebook`, scenario `working` on both) The journey links bob to the laptop and reloads. On the base card, `Talk to T-3PO`, play `ear/fixtures/new-thread-elitebook.wav`, `click`. bob logs `launch fix the oauth redirect on elitebook by T-3PO`, the laptop `launch fix the oauth redirect in elitebook-proj-rig over the link from`, and bob launches nothing. `double_click`: Now leads with `1/2 asked ... elitebook` / `? rig: fix the oauth redirect`; `down` shows `2/2 ... 127.0.0.1` / `+ T-3PO` / `Started: fix the oauth redirect` / `in rig on elitebook`. On T-3PO's card choose `Undo`: the laptop logs `thread.stop` and `thread.archive on fix the oauth redirect`, bob logs neither, and the card reads `Undone: fix the oauth redirect on elitebook`.
- **Proof.** `t3po-machines`: `01-words-name-the-laptop`, `02-launched-card-on-elitebook`, `03-t3po-says-elitebook`, `04-undone-on-elitebook`; `t3po`: `01-confirm-to-t3po`, `02-t3po-card`; `t3po-undo`: `01-undo-row`, `02-undone`; `t3po-model`: `01-no-t3po-yet`, `02-sonnet-low-picked`, `03-terra-from-t3`; `t3po-reset`: `01-before-reset`, `02-reset-done`.

## Gotchas

- The fake's T-3PO launches only when the words contain "new thread" or "start", and never on its
  first turn, its standing instructions. Its child's `/transcript` stamps `senderThreadId` with
  T-3PO's id, which the undo driver checks before touching a thread.
- As T3 does, the fake marks a thread read at its first message, so T-3PO's replies and the
  threads it launches finish as `+` cards. Before that fix they finished without a glyph and
  sorted after every unseen card.
- After `Undo` the operator lands on T-3PO's card, which reads `Undone: ...`. It is not settled:
  T3's settle clears T-3PO's pin.
- The fake's T-3PO launches on another machine when the words name a machine in its links file, matched with spaces removed, since the ear may hear `elite book`. It records the call as a `t3_thread_launch` tool item with the new thread's id, as T3 does in T-3PO's transcript; that item is Undo's proof, since T3 stamps no sender on a thread launched over a link. The launched thread stops on a question, so it has a card while it still counts as working.
- `t3po-machines` keeps the dev session for the ear, so bob's label is `127.0.0.1`, not `fake T3`.
- What the real T-3PO does with the words (pick a project, launch, relay, undo by voice) is the
  model's work, checked live by `scripts/t3po-check.ts` (`docs/T3PO.md`), not here.
- Words to T-3PO always wait for a tap, even with `Send without confirming` on.
- The fake's model list is made up in `PROVIDERS` in `scripts/fake-t3.ts`, with a legacy model and a
  disabled provider the picker must hide. Whether a real model switch keeps T-3PO's context is
  checked on the live server, in `docs/T3PO.md` (Choosing its model).
