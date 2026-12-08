# The digest

When a thread stops with a finished or failed turn, its card shows the reply's first lines at
once, and a few seconds later the digest service's four short lines replace them. The thread
screen leads its reply with the same lines. With the service down, slow or Off, nothing waits:
the card keeps its first lines and every row works.

## Sub-features

- `digest-first-lines`: the card shows the reply's first lines the moment the thread stops.
- `digest-swap`: the digest's lines replace them in place when the service sends them.
- `digest-thread`: the thread screen shows the digest, a blank line, then the whole reply.
- `digest-down`: with nothing answering at the digest's address, the card keeps its first lines.

## How to get to it (user POV)

- Wait on Now while a thread works; when it stops its card is the first one.

## Driving it with verify.ts

Run `bun scripts/verify.ts run digest digest-down`.

Preconditions:

- Fake scenario `digest` at speed 4: one thread that edits four files and runs the tests for
  about 40 s, then stops with a two-paragraph reply. `?rest=never` keeps the glasses awake.
- `digest`: `sim.ts up --digest stub` runs `digest/main.ts --stub` on the fake with
  `DIGEST_STUB_MS=3000`, and points the app at it with `VITE_DIGEST_URL`.
- `digest-down`: `--digest down` points the app at a free port where nothing answers.

- **Working.** The base card says `1 agent working`.
- **First lines.** Card `1/1  done just now`, `api: add rate limit to the public api`, then `Rate limit added to the public API. Each token gets 100 ...` wrapped. Shot `first-lines`.
- **Digest.** About 3 s later the body reads `Rate limit added to the public API`, `Each token gets 100 requests a minute`, `Four new tests pass`. Shot `digest`.
- **Menu.** `click`: `Send "commit this"` leads. Choose `Open`: the digest's lines, then `The bucket lives ...`. Shot `thread-leads-with-digest`.
- **Down.** In `digest-down` the first lines are still on the card 8 s after the stop; `click` still shows `Send "commit this"` and `Open`, the suggestion above as text and under `Open` as a list. Shots `unreachable-first-lines`, `unreachable-menu`.

## Gotchas

- The stub cuts each of the reply's first sentences at its first comma or colon. It proves the
  path, not the words: `docs/DIGEST.md` judges real models' digests.
- The fake never visits the thread, so the card is `done`, not `+`: T3 counts a never-visited
  thread as finished-unseen only once visited.
- The simulator draws a text upgrade a moment after the bridge has it; the journey waits 800 ms
  before each shot.
