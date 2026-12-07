# T3 data layer

What a screen author uses to read T3 Code and act on it. All of it lives in `src/t3/`. Only
`client.ts` touches the network. The rest are pure functions.

## Connect

`connectT3({ origin, token, onStatus, onShellItems? })` returns a `T3Client`. The shell rows it
decodes (`ThreadShell`) carry `status`, `pendingRuntimeRequest` and `unseen`. `unseen` is
`"finished"` or `"failed"` by T3 Code's own sidebar rule, or `null`.

## Read a thread

`client.subscribeThread(threadId, onFeed)` streams a `ThreadFeed` and returns an unsubscribe.
`client.readThread(threadId)` is one bounded read. `client.latestReply(threadId)` returns the
newest user or assistant message. The feed has these fields:

- `status`, `activeRunId` and `queued`, the count of messages waiting for a turn.
- `activity`: at most 8 ASCII lines, newest last, each with a `running`, `done` or `failed` state.
- `reply`: the latest assistant text. It grows while `streaming` is true.
- `pending`: the oldest open request. A `question` carries each question with its options. An
  `approval` carries `id` and `requestKind`. `other` is a request the glasses cannot answer.

```ts
const stop = client.subscribeThread(id, (feed) => {
  if (feed.pending?.kind === "question") showQuestion(feed.pending.questions[0]);
  else showTicker(feed.activity.slice(-4).map((a) => a.label)); // "Run: pnpm test", "You: also..."
});
```

`applyThreadItems(feed, items)` in `feed.ts` is the reducer behind it, fed by `decodeThreadItem`.

## Act

Builders in `commands.ts` return a `T3Request`. `client.run(request)` sends it.

| Builder | Effect |
|---|---|
| `answerQuestion(threadId, requestId, { [questionId]: value })` | An option's `value`, free text, or a list for multi-select |
| `interrupt(threadId)` | Stops the run, as T3 Code's Stop button does; queued messages stay held |
| `respondToApproval(threadId, requestId, decision)` | `accept`, `acceptForSession` or `decline` |
| `launchThread({ projectId, title, text, model, runtimeMode, worktree?, plan? })` | A new thread |
| `settleThread`, `archiveThread`, `markVisited(threadId, shell.updatedAt)`, `markUnread` | Thread housekeeping |

Send a message with `client.sendMessage`. It reports what happened: `steered` into the running
turn, `started` a turn, or `queued` behind one.

```ts
const { delivery } = await client.sendMessage({ threadId, text: "also add a test" });
if (delivery === "queued") flash("Queued"); // mode: "auto" (default), "steer" or "queue"
```

`client.listProjects()` lists projects. Opening a thread on the glasses should call
`markVisited`, so T3 Code clears its unseen mark too.

## Prove it

`bun scripts/prove-live.ts [steer queue approval question unseen projects]` runs each command on
demo threads it launches and prints the feed before and after. `bun scripts/measure-feed.ts`
measures the bytes a thread read costs.
