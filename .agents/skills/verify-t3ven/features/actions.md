# Actions and Quick reply

Actions lists what the operator can do to a thread: talk, interrupt while it works, Quick reply,
settle. Quick reply sends a short message in one tap, and learns the operator's own phrases: a
message they typed or said to two threads leads Quick reply in the same situation, and the phone
page lists it. A tap on a row teaches nothing.

## Sub-features

- `actions-rows`: only rows that apply; `Interrupt` only while working.
- `quick-next`: T3 Code's suggestion leads, quoted, then the facts' rows, then the phrases and
  defaults; journey `next` (card.md) drives it and sends the suggestion as said.
- `quick-defaults`: `Continue`, `Run the tests`, `Commit it`, `Explain briefly`, `Stop and summarize`.
- `quick-send`: a tap sends the row and says `Sent`.
- `quick-learn`: words typed to two failed threads lead Quick reply on the third; a tapped row
  does not count.
- `quick-phone`: the phone page's Quick reply card lists the phrase, `Sent 2 times`, with `Remove`.

## How to get to it (user POV)

- On a Thread, tap: Actions. Choose `Quick reply`.

## Driving it with verify.ts

Run `bun scripts/verify.ts run actions`. It runs in pocket, since it types.

Preconditions:

- Fake scenario `phrases`: three failed and three finished threads, none working.
- Pocket, whose menus are lists: Quick reply's rows are the same either way, since it starts on its first.

- **Actions.** Open the failed `bump node in ci` card, `Open`, `click`. The list is `Talk`, `Quick reply`, `Settle`.
- **Defaults.** Choose `Quick reply`. The rows are the five defaults in order.
- **Send.** Choose `Commit it`. The server logs `message.dispatch on bump node in ci: "Commit it` and a page says `Sent`. It teaches nothing.
- **Typed.** On the thread, `j.type("commit it")`: the confirm page, `click`, and the server logs `message.dispatch on bump node in ci: "commit it"`.
- **Again.** Back on Now, the same typed words on `fix flaky upload test`.
- **Learned.** Quick reply on `rotate the deploy key` leads with `Commit it`, then `Continue`, `Run the tests`.
- **Phone.** Settings shows `Commit it`, `Sent 2 times`: the two typed, not the tapped row.
- **Proof.** Shots `01-quick-reply-defaults`, `02-quick-reply-learned`, `03-phone-phrases`.

## Gotchas

- A tapped quick reply goes back to the Thread; the thread then works, so its card leaves Now.
  Swipe `up` to the first card before looking for the next title.
- The firmware resets a list's selection to the first row on every rebuild and never tells the
  app. `j.choose` counts on that; hand-driving must too.
- `Interrupt` is proven in [thread.md](thread.md), on a working thread.
