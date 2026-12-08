# Questions and approvals

An agent's question shows with its choices, and a tap answers it at once. An approval shows on
the thread, and a tap opens a plain list. After an answer the HUD moves to the next thread asking.

## Sub-features

- `decide-question`: the choices, then `Say it`, under the question.
- `decide-answer`: a tap answers, the strip says `Sent`, the server gets the answer.
- `decide-next`: after an answer, the next asking thread.
- `decide-approval`: `Allow`, `Allow for session`, `Deny`.

## How to get to it (user POV)

- On Now, tap a `?` card, then `Answer`.
- On Now, tap a `!` card, `Open`, then tap the thread.

## Driving it with verify.ts

Run `bun scripts/verify.ts run decide`.

Preconditions:

- Fake scenario `all`: the question `which migration first` leads, the approval `migrate staging` is second.

- **Answer.** On the question card `click`, choose `Answer`. The list is `Squash`, `Keep separate`, `Say it`, with the question beside it.
- **Choose.** Choose `Keep separate`. A page says `Sent` and the server logs `runtime-request.respond on which migration first: {"squash":"Keep separate"}`.
- **Next.** The glasses move on to `asked for OK` and `api: migrate staging`.
- **Approval.** `click`, choose `Open`. The thread shows `pnpm db:migrate --env staging`. `click`: the list is `Allow`, `Allow for session`, `Deny`.
- **Allow.** Choose `Allow`. The server logs `runtime-request.respond on migrate staging: "accept"` and the thread shows `staging migrated`.
- **Proof.** Shots `01-question` to `05-approved-reply`.

## Gotchas

- The question's list container comes before its text container, so the page text puts the
  choices first.
- Approvals get no design work by `docs/VISION.md`; assert that they work, not how they look.
- `Say it` needs the ear; this journey does not hold.
