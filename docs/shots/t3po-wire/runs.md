# T-3PO wiring: evidence

Run on 2026-12-08 at the head of `feat/t3po-wire`.

## Fake server (`bun scripts/sim.ts up --fake all`)

- `01-card-outcome-first.png`: a finished card on Now shows its four HUD lines and nothing else.
- `02-thread-outcome-first.png`: the same thread opened. The HUD lines, a blank line, then the body.
- `03-quick-reply-started.png`: Quick reply `Run the tests`. The strip says `Started`, and the reply shows.
- `04-steer-ticker.png`: Quick reply `Continue` on a working thread. The ticker shows `You: Continue`, without the suffix.
- `05-phone-reset-confirm.png`, `06-phone-reset-done.png`: Reset T-3PO asks with `Tap again`, then says `Done`.

What the fake received, from `.sim/fake.log`:

    [fake-t3] message to fix oauth redirect: "Run the tests\n\n(Sent from smart glasses with a tiny screen. End your reply with this block, nothing after it:\nHUD:\n<1 to 4 lines, plain ASCII, each under 40 characters, outcome first, no markdown>)"
    [fake-t3] message to rotate staging certs: "Continue\n\n(Sent from smart glasses with a tiny screen. ...)"

## Live server on bob (`bun scripts/sim.ts up`, demo fence on)

1. No T-3PO existed. `bun scripts/say.ts t3po "Without using any tools: in one short sentence, what does git rebase do?"`
   ran the app's `say` driver. It made T-3PO and queued the question behind its first turn:

       Queued -> thread:project:dbe7fa2e-...:25bcb576-...-a647a67a2d00

2. Its shell row and reply:

       {"title":"t3ven demo feat-t3po-wire-fc5ad622c92bc61c: T-3PO","project":"No project",
        "pinnedAt":"2026-12-08T01:09:08.925Z",
        "modelSelection":{"instanceId":"claudeAgent","model":"claude-sonnet-5-5","options":[{"id":"effort","value":"low"}]},
        "runtimeMode":"full-access","tags":["t3ven demo feat-t3po-wire-fc5ad622c92bc61c: T-3PO"],"status":"completed"}
       reply: "Git rebase replays your branch's commits on top of a different base commit, giving you a cleaner,
       linear history.\n\nHUD:\nrebase = replay commits on new base\nResult: linear history, rewritten commits"

3. `07-live-t3po-card.png`: the reply as the first card on Now, led by its two HUD lines.
4. `08-live-reset-done.png`: Reset T-3PO on the phone page. The count drops from 2 to 1 as the old T-3PO is archived.
   Live threads tagged as T-3PO afterwards: one (`...1964f1caf52b`). The first (`...a647a67a2d00`) is archived.
   Live threads with T-3PO only in their title, such as "T-3PO: the concierge thread and the HUD digest", carry no
   tag and are not taken for T-3PO.
5. `bun scripts/demo.ts cleanup` archived both T-3PO threads and the one demo thread. No tagged T-3PO is live.
