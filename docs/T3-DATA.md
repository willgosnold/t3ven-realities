# T3 data layer

What a screen author uses to read T3 Code and act on it, in `src/t3/`. Only `client.ts` touches
the network. `connectT3({ origin, token, onStatus, onShellItems?, onRefused? })` returns a
`T3Client`. `onRefused` fires when T3 turns the token away. `client.wake()` reconnects at once, or
replaces an open socket that does not answer a ping in 2 seconds. Shell
rows carry `unseen`: `"finished"` or `"failed"` by T3 Code's own sidebar rule, or `null`, and
`pullRequest`: the PR the sidebar shows, with its state, checks and diff counts, or `null`. The
shell already holds it, so it costs no request. `bun scripts/measure-facts.ts` counts how many
live threads carry each fact.

## Read a thread

`client.subscribeThread(threadId, onFeed)` streams a `ThreadFeed` and returns an unsubscribe.
`client.readThread(threadId)` is one bounded read. The feed has these fields:

- `status`, `activeRunId` and `queued`, the count of messages waiting for a turn.
- `activity`: at most 8 ASCII lines, newest last, each with a `running`, `done` or `failed` state.
- `reply`: the latest assistant text. It grows while `streaming` is true.
- `pending`: the oldest open request. A `question` carries each question with its options. An
  `approval` carries `id` and `requestKind`. `other` is a request the glasses cannot answer.
- `conversation`: the messages the bounded window holds, oldest first, each `{ id, by, text,
  runId, at }` with `by` `you`, `sent` (another agent's) or `agent`. It stays live through turn
  items and text deltas, and a snapshot after a reconnect joins it rather than replacing it.
- `older`: T3's opaque cursor for the history before `conversation`, or null at the first message.

```ts
const stop = client.subscribeThread(id, (feed) => {
  if (feed.pending?.kind === "question") showQuestion(feed.pending.questions[0]);
  else showTicker(feed.activity.slice(-4).map((a) => a.label)); // "Run: pnpm test", "You: also..."
});
```

## Read back through a thread

`client.readHistory(threadId, cursor)` reads one page before `cursor` (a feed's `older`, then each
page's own) from `GET /api/orchestration/threads/:id/history` with `view=conversation` and the
compact options in `HISTORY_QUERY`, and gives `{ said, older }`. Read it on the thread's own
machine. `conversation.ts` joins pages to the window (`held`, `withPage`) and picks what a reader
shows (`entries`): every message sent, and each turn's last reply with words in it. The Thread
screen asks for a page through the `t3.history` effect, never on opening.

```ts
const feed = await client.readThread(id);              // the window, and feed.older
const page = await client.readHistory(id, feed.older!); // one older page, and page.older
```

`bun scripts/measure-history.ts` reads back through the busiest live threads, read-only, and
prints counts and sizes only.

## Suggested next message

With T3 Code's Labs setting `promptSuggestionsEnabled` on, a completed Claude or Codex turn
leaves one predicted next message. `client.subscribeSuggestion(threadId, fn)` streams it as
`{ runId, text }` or null. `suggestionFor(thread, suggestion)` in `suggestion.ts` returns the text
while its run is still the thread's latest and completed. It leads every menu's reply rows.
`suggestionsOn(client)` reads whether the setting is on (`server.getSettings`, read scope). See
`docs/research/suggestions.md`.

## Last turn

`client.readLastTurn(threadId)` reads the latest run that left the queue, the message that asked
for it and the last reply after that, from one bounded read. The digest service (`docs/DIGEST.md`)
digests that reply.

## Act

Builders in `commands.ts` return a `T3Request`. `client.run(request)` sends it.

| Builder | Effect |
|---|---|
| `answerQuestion(threadId, requestId, { [questionId]: value })` | An option's `value`, free text, or a list for multi-select |
| `interrupt(threadId)` | Stops the run, as T3 Code's Stop button does; queued messages stay held |
| `respondToApproval(threadId, requestId, decision)` | `accept`, `acceptForSession` or `decline` |
| `launchThread({ projectId, title, text, model, runtimeMode, worktree?, plan? })` | A new thread |
| `snoozeThread(threadId, snoozedUntil)` | Hides it until then, as T3 Code's Snooze does |
| `settleThread`, `archiveThread`, `markVisited(threadId, shell.updatedAt)`, `markUnread` | Thread housekeeping |

Send a message with `client.sendMessage`. It reports what happened: `steered` into the running
turn, `started` a turn, or `queued` behind one.

```ts
const { delivery } = await client.sendMessage({ threadId, text: "also add a test" });
if (delivery === "queued") flash("Queued"); // mode: "auto" (default), "steer" or "queue"
```

The HUD never calls `sendMessage` from a screen. It returns a `say` effect, whose driver sends
the operator's words as said and shows the delivery in the strip.

`client.listProjects()` lists projects. `client.ensureScratch()` returns T3's "No project" scratch
project, made if missing. A screen showing a thread calls `markVisited` through `seeing` in
`src/hud/open.ts`, while the thread is unseen or was never visited.

## Fake server

`scripts/fake-t3.ts` plays scripted threads over the real protocol, driven by the app's
commands. Scenarios: `question`, `finished`, `failure`, `streaming` (steer, queue, stop),
`approval`, `working` (a long run that started 20 minutes ago), `suggestion`, `facts` (a green PR that
`Merge it` merges, and one with failing checks), `next` (replies as agents write now, one with a
suggestion), `digest` (a run that stops with a long reply), `history` (a nine-turn thread whose
window holds three turns, its `/history` paged six messages at a time after 1.5 s with the
second page failing once, and a working thread with two turns behind its ticker), and `all`
(without `history`). It prints every message it
receives to its log (`.sim/fake.log` under the simulator), as received. Its `/api/auth/session`
answers the token `refused` with no session. Run `bun scripts/sim.ts up --fake streaming` for the simulator. In a
test, `startFakeT3("question", { speed: 0.02 })` returns `{ origin, ready, stop }`.

## Prove it

`bun scripts/prove-live.ts` runs each command on live demo threads. `bun scripts/smoke.ts
[--fake]` checks the shell and a feed. `bun scripts/demo.ts launch|show|cleanup` manages demo
threads. `bun scripts/measure-feed.ts` measures the bytes a thread read costs.
