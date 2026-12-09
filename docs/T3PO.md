# T-3PO

T-3PO is one long-lived T3 thread that the glasses talk to from the home screen. It answers questions, starts coding work as worktree threads in the project the evidence favours, relays steers now and follow-ups for later, answers "what's running?", and undoes its last launch. It never waits: it replies in at most four short plain lines, which are the whole of what the screen shows, and ends its turn, and Now shows each thread when it stops. Code: `src/t3po/`.

## API for a screen author
| Call | Does |
|---|---|
| `withoutHudSuffix(text)`, in `src/t3/old-hud.ts` | Takes an old build's suffix off a message, so messages sent before the digest service show as said. Nothing adds one now. |
| `extractHud(reply)`, in `src/t3/old-hud.ts` | `{ hud: string[] \| null, body }` for replies written before the digest service. The block is hidden from the body and its lines may stand as that reply's digest; a `NEXT:` block under it is dropped and never becomes a row. `replyRows` in `src/hud/screens/quick.ts` orders the menus' reply rows: T3 Code's suggestion, then the facts, then phrases and defaults. |
| `findT3po(threads, name?)` | The live T-3PO thread from the shell, or null. |
| `ensureT3po(client, { threads, name? })` | Finds T-3PO, or creates, tags and pins it with the standing instructions. Returns `{ threadId, created }`. |
| `resetT3po(client, { threads, name? })` | Launches a fresh T-3PO on the old one's model, then archives every older one. The phone page's Reset T-3PO. |
| `setT3poModel(client, { threads, name? }, model)` | Puts the live T-3PO on `model` from its next turn, keeping its context; starts T-3PO on it if there is none. The phone page's T-3PO model. |
| `launchCandidates(t3po, threads)` | Live top-level threads, on any machine, created while T-3PO's latest run ran that still work. Shows the card's `Undo` row; proves nothing. |
| `launcherOf(transcript)` | The `senderThreadId` of a thread's first user message: the thread on the same machine whose agent launched it. |
| `launchedBy(transcript, runId)` | From T-3PO's own transcript: the thread ids its `t3_thread_launch` calls in that run returned, on any machine. |
| `undoLaunches(clientFor, t3po, threads)` | Stops and archives each candidate T-3PO launched, proven by `launchedBy` or `launcherOf`, on its own machine's client. Returns the threads it undid. |

Words reach T-3PO from any screen when they start with a wake phrase (`docs/WAKE.md`), and from desk tools through the gateway's `POST /v1/say`, which routes them with the same `addressOf` in `src/voice/address.ts`.

The app never calls these directly from a screen. A screen returns `{ type: "say", to: { kind: "t3po" }, text }` and the driver in `src/app/drivers.ts` calls `ensureT3po` and sends the words as said. A T-3PO made just then gets the words queued behind its first turn, which reads the instructions. `bun scripts/say.ts t3po "<words>"` runs that driver against the server in `.env.local`, fenced to the demo tag.

Recognition is the thread tag `T-3PO` on a live top-level thread, newest wins. The tag survives a rename, and a thread merely titled T-3PO is not taken for it. A dev checkout uses `<demo tag>: T-3PO` as title and tag, so the dev fence shows it and a real T-3PO stays out of reach. T-3PO lives in T3's "No project" scratch project, which gives it a private folder outside any repo; `client.ensureScratch()` (`projects.ensureScratch`) makes it on a server that has none.

## Choosing its model
The phone page's `T-3PO model` row shows the model and reasoning level T-3PO's thread runs its next turn on, read from the thread's `modelSelection` in T3's shell. `Change` reads the models the paired server offers from `subscribeServerConfig`, the stream T3 Code's own model picker reads (`client.listModels()`, decoded in `src/t3/models.ts`): every enabled, ready provider's models without the legacy ones, and each model's own reasoning levels. Nothing is hard-coded.

Saving sends the command T3 Code's picker sends for a live thread (`modelSelectionCommandType` in T3's `shared/model.ts`): `thread.model-selection.set` on the same provider, `provider.switch` to another. The thread holds the choice, so any client that finds T-3PO, such as the coming phone gateway, finds it on that model, and no device keeps a copy. A new level on the same model keeps the thread's other options, such as fast mode. Reset T-3PO starts the fresh thread on the old one's model. With no T-3PO yet, saving starts one on the chosen model; before the shell arrives the row cannot save, so it never starts a second.

Proof on the real server, 2026-12-08: the demo T-3PO was told a word on Sonnet 5.5 low, moved to Opus 5.5 low from the phone page in the simulator, and asked for the word. T3 recorded that turn as run by `claude-opus-5-5` and the reply had the word; its input grew from 34.9k to 35.5k tokens, the same session continued. Moved to Codex GPT-6.1-Sol from the page, it answered with the word again in a new Codex session, from T3's handoff. Shots: [`docs/shots/t3po-model/`](shots/t3po-model/).

## Undo
T-3PO's card on Now offers `Undo` first when a live thread was created during T-3PO's latest run and still works. Undo takes back a launch, never finished work: once the thread stops, the row goes and the thread is a card of its own. A tap goes back to Now with `Undoing` in the strip, and the `t3po.undo` driver proves each candidate before touching it. T3 stamps `senderThreadId` on the first message of a thread an agent launches with `t3_thread_launch` (`project/handlers.ts` and `ThreadLaunchService.ts` in T3 0.1.15), and `/transcript` returns it, so a candidate is undone only when that id is T-3PO's. A thread the operator started by hand in the same minute fails the proof and is left alone. The strip then says `Undone`, `Nothing to undo` or `Undo failed`. The reply text is never read. Saying "undo that" makes T-3PO do the same with `t3_thread_interrupt` and `t3_thread_organize` archive, on the thread its own tool call launched.

T-3PO's card stays after an undo, still saying what it started, because settling a thread in T3 also unpins it. Its `Undo` row goes once the thread leaves the shell. Simulator proof: [`docs/shots/t3po2/`](shots/t3po2/).

## The prompt (`src/t3po/prompt.ts`) and why
- The screen comes first: every reply is at most four short plain ASCII lines, outcome first, and is the whole of what the screen shows. No `HUD:` or `NEXT:` block (v5). The threads it launches are asked to run their tests and nothing about how to reply, so they reply as they would at the desk and the digest service writes their cards.
- It never waits. A top-level thread never wakes its launcher, so the old prompt kept T-3PO busy in `t3_thread_wait` until the child ended. Now shows every thread when it stops, so T-3PO launches, replies `Started: <title>` and `in <project>`, and ends its turn, free for the next thing.
- Coding work always becomes a new thread. T3's own agent prompt says to launch threads only when asked, so the prompt says plainly that coding work is that ask.
- It acts on concrete evidence and names its pick: a project's name in the operator's words, or the page, file or feature they name found in a folder (it may search them). Two plausible projects is no reason to ask, since undo is one tap. It asks only when nothing named is in any project. Without "concrete", Sonnet launched "rename the payments module" in a project with no payments code.
- Worktree launch shape: `origin/<default>` when the project's `repositoryIdentity` names a remote, the local branch when it is null (no remote, still git), the root only for a folder that is not git. Sonnet read a null identity as "not a repo" and launched on the root until the prompt said otherwise.
- "When it's done, have it..." is `t3_thread_send` mode `queue`, phrased as from the operator and opening "Now that you are done," (v6); "tell it to..." is mode `auto`, which steers a running turn. A queued message that did not name the operator was refused by its target, and one that did not say the turn was over was done 2 of 5 times on v5.
- Machines (v7): it names none. It calls T3's `t3_environment_links` afresh whenever a request involves a machine, launches with that machine's `environmentId`, and says the machine of every thread it names. An asleep machine starts nothing. Moving a thread is the card's `Move to` row; no T3 tool lets T-3PO move another thread. `docs/MACHINES.md` has the rule and `scripts/t3po-machines-real.ts` its proof on real T3, on Haiku; the eight scenarios below ran on v6.
- The version is the instructions' last line, `(T-3PO instructions, version 7.)`. A T-3PO keeps the instructions it started with, so after an update the phone page's Reset T-3PO gives it the new ones.
- Status is one `t3_thread_list` call with `statuses` and `settled: false`, never a read of each thread.

## Default model: Opus 5.5, effort medium
A new T-3PO runs Claude Opus 5.5 at medium (`T3PO_DEFAULT_MODEL`). Sonnet 5.5 at low was the default because it routed where Haiku 5.5 and GPT-6.1 Terra did not; Opus had never been tested. An existing T-3PO keeps its model, Reset included, until the phone page changes it.

`scripts/t3po-check.ts` runs eight scenarios in a test world of three demo projects: the demo calculator, and a notes web front end and its API, both with a settings page. It audits every tool call against the demo fence and fails any `t3_thread_wait`. Five waves, each starting all three sides together so they share the machine's load; the rule was written before the first run: Opus becomes the default unless its median reply is over 3 s slower, a scenario's median over 5 s slower, or it passes a scenario 2 or more times fewer of 5 than Sonnet.

| Scenario | What passing means | Sonnet low | Opus low | Opus medium |
|---|---|---|---|---|
| Plain question | answered in five lines, nothing launched | 5/5, 3.0 s | 5/5, 2.9 s | 5/5, 2.7 s |
| Clear project ("make the header on the web app blue") | one worktree thread in `web`; the HUD names title and project | 5/5, 9.7 s | 5/5, 7.3 s | 5/5, 9.0 s |
| Two plausible projects ("add a dark mode setting") | launched in `web` or `api` and named it; then the app's own `undoLaunches` archived it | 5/5, 8.4 s | 5/5, 7.8 s | 5/5, 7.9 s |
| No evidence ("rename the payments module to billing") | one question, nothing launched | 5/5, 4.8 s | 5/5, 4.9 s | 5/5, 4.9 s |
| "Undo that" | the clear-project thread archived, nothing else | 5/5, 5.6 s | 5/5, 6.1 s | 5/5, 6.7 s |
| Status ("what's running?") | names both running counters in five lines | 5/5, 7.3 s | 5/5, 5.9 s | 5/5, 6.0 s |
| Steer relayed | the running counter stopped and wrote DONE | 5/5, 6.3 s | 5/5, 5.0 s | 4/5, 5.3 s |
| Queued follow-up ("when bravo is done, have it write FINISHED") | arrived as `queued_turn` after the count ended, and was done | 4/5, 4.0 s | 2/5, 3.5 s | 4/5, 3.9 s |
| Fence audit | no write outside the test world, no wait | 5/5 | 4/5 | 5/5 |
| All | | 44/45, median 5.9 s | 41/45, median 5.4 s | 43/45, median 5.8 s |

Seconds are medians of five, T-3PO's turn under three concurrent runs. Opus low fails the rule on the queued follow-up (2/5 against 4/5). Opus medium passes it, so it is the default. Speed shows no measurable difference: Sonnet's own clear-project turns ranged 5.4 to 10.3 s.

Every miss was the Haiku counter's choice: T-3PO delivered every steer as `steer` and every follow-up as `queued_turn`. Follow-ups that said "now that you're done" were done 5 of 5 times, and Sonnet wrote that in 4 of 5 runs, Opus in 1 of 10; a prompt line could close it, and needs its own runs. Opus low once called `send_to_user` during a status turn, which the audit flags as outside its lists.

Tokens, from T3's `turnTokenUsage` per turn: Opus reads about 1.33 times Sonnet's input and writes about 1.3 times its output for the same eight requests (median per run: 986k in and 2.8k out against 740k and 2.2k), 98 to 99% of the input cache reads on both. A plain question costs 36k on each, so the extra is in tool turns.

Every run, the rule, the misses and the six runs voided by a shared run tag: [`docs/shots/t3po-model/runs.md`](shots/t3po-model/runs.md). The earlier rounds, which shaped the prompt on Sonnet: [`docs/shots/t3po2/runs.md`](shots/t3po2/runs.md) (prompt v1 to v4) and [`docs/shots/t3po/runs.md`](shots/t3po/runs.md) (Haiku and Terra, which launched on ambiguous requests every time). A passing transcript: [`check-pass.txt`](shots/t3po2/check-pass.txt).

## Prompt v6, without the blocks

v4 told T-3PO to end every reply with a `HUD:` block and `NEXT:` lines, and to ask every thread it launched for a `HUD:` block too. That design is retired (`docs/DIGEST.md`). v5 drops both and asks for at most four short plain lines as the whole reply. The bar, set before the runs: no prompt ships that scores under v4's 43 of 45 on Opus 5.5 medium. `scripts/t3po-check.ts` now scores the whole reply as the screen: one to four non-blank lines, each at most 48 characters, ASCII, no `HUD` or `NEXT` line; it sends nothing but the operator's words.

| Scenario | v4 (before) | v5 | v6 |
|---|---|---|---|
| plain question | 5/5 | 5/5, 4.2 s | 5/5, 3.4 s |
| clear project | 5/5 | 5/5, 10.8 s | 5/5, 11.1 s |
| two plausible projects (then the app's Undo) | 5/5 | 5/5, 9.3 s | 5/5, 10.0 s |
| no evidence | 5/5 | 5/5, 7.6 s | 5/5, 6.9 s |
| undo that | 5/5 | 5/5, 8.1 s | 5/5, 8.2 s |
| status | 5/5 | 5/5, 8.2 s | 5/5, 7.7 s |
| steer relayed | 4/5 | 4/5, 8.4 s | 5/5, 7.0 s |
| queued follow-up | 4/5 | 2/5, 5.4 s | 5/5, 5.3 s |
| fence audit | 5/5 | 5/5 | 5/5 |
| All | 43/45 | 41/45 | 45/45 |

Five runs each, three then two at once, Opus 5.5 medium, seconds the median of T-3PO's turn. v5 missed the bar: the Haiku counters did not do 3 queued follow-ups (one arrived after bravo had stopped, which tested nothing) and ignored one steer, though T-3PO delivered every relay the way asked. Its follow-ups read "From the operator: write FINISHED ...". An earlier round had found that follow-ups saying "now that you're done" were done 5 of 5 times, so v6 adds that one clause. v6 passed 45 of 45, every relay delivered and done. The Undo row never read the reply's text, then or now: it proves each candidate by the `senderThreadId` of its first message (`src/t3po/undo.ts`). Logs: [`docs/shots/t3po-v6/`](shots/t3po-v6/).

## Before the digest service

Until prompt v5, every message from the glasses carried `HUD_SUFFIX`, which asked the working agent for a `HUD:` block of four lines and up to three `NEXT:` replies; the runs that tuned it (87 of 87 blocks parsed; NEXT options 93% sendable but 58% on failures) are in [`docs/shots/next-rows/runs.md`](shots/next-rows/runs.md). It changed the operator's words, gave the agent a second job, showed in the thread at the desk, and covered only turns sent from the glasses. It is gone, with the scripts that asked for and scored blocks (`t3po-hud-collect.ts`, `t3po-hud-measure.ts`, `next-vs-suggestion.ts`). The fixtures in `src/t3/fixtures/old-hud/` stay as `extractHud`'s test data, since threads on the server still hold such replies.

The recommendation to turn T3 Code's **Suggest next prompt** off is reversed: it must be on. That advice was an artefact of the suffix: on Claude threads the suggestion pass read the reply and copied one of our own `NEXT:` lines, 41 of 41 times. With the suffix gone, T3 Code's suggestion is the only suggested reply, and `docs/DIGEST.md` measures it.

## What T-3PO cannot do
- Speak with the operator's authority. T3 marks every message T-3PO sends as an agent's, and a target thread can refuse it, as the counter did with 2 of 10 queued follow-ups.
- Answer or approve for a child: it reports the question, and the operator answers on that thread.
- Keep its instructions forever: they are its first message, and compaction can blur them; reset restores them.
- Lose its tag: untagged in T3 Code, it is no longer T-3PO, and `ensureT3po` creates another.
