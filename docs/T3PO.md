# T-3PO and the HUD digest

T-3PO is one long-lived T3 thread that the glasses talk to from the home screen. It answers questions, starts coding work as worktree threads in the project the evidence favours, relays steers now and follow-ups for later, answers "what's running?", and undoes its last launch. It never waits: it replies in a `HUD:` block and ends its turn, and Now shows each thread when it stops. Code: `src/t3po/`.

## API for a screen author
| Call | Does |
|---|---|
| `withHudSuffix(text)`, `withoutHudSuffix(text)` | Add `HUD_SUFFIX` to a message from the glasses, or take it off one to show it. |
| `extractHud(reply)` | `{ hud: string[] \| null, next: string[], body }`. Lines are cleaned to ASCII. `outcomeFirst` in `src/hud/text.ts` shows `hud.slice(0, HUD_MAX_LINES)` first. `next` is the agent's `NEXT:` replies; `agentOptions` in `src/hud/shell.ts` gives them for a thread's latest run, and `replyRows` in `src/hud/screens/quick.ts` orders the menus' reply rows. |
| `findT3po(threads, name?)` | The live T-3PO thread from the shell, or null. |
| `ensureT3po(client, { threads, name? })` | Finds T-3PO, or creates, tags and pins it with the standing instructions. Returns `{ threadId, created }`. |
| `resetT3po(client, { threads, name? })` | Launches a fresh T-3PO on the old one's model, then archives every older one. The phone page's Reset T-3PO. |
| `setT3poModel(client, { threads, name? }, model)` | Puts the live T-3PO on `model` from its next turn, keeping its context; starts T-3PO on it if there is none. The phone page's T-3PO model. |
| `launchCandidates(t3po, threads)` | Live top-level threads created while T-3PO's latest run ran that still work. Shows the card's `Undo` row; proves nothing. |
| `launcherOf(transcript)` | The `senderThreadId` of a thread's first user message: the thread whose agent launched it. |
| `undoLaunches(client, t3po, threads)` | Stops and archives each candidate whose `launcherOf` is T-3PO. Returns what it undid. |

The app never calls these directly from a screen. A screen returns `{ type: "say", to: { kind: "t3po" }, text }` and the driver in `src/app/drivers.ts` calls `ensureT3po`, adds the suffix and sends. A T-3PO made just then gets the words queued behind its first turn, which reads the instructions. `bun scripts/say.ts t3po "<words>"` runs that driver against the server in `.env.local`, fenced to the demo tag.

Recognition is the thread tag `T-3PO` on a live top-level thread, newest wins. The tag survives a rename, and a thread merely titled T-3PO is not taken for it. A dev checkout uses `<demo tag>: T-3PO` as title and tag, so the dev fence shows it and a real T-3PO stays out of reach. T-3PO lives in T3's "No project" scratch project, which gives it a private folder outside any repo; `client.ensureScratch()` (`projects.ensureScratch`) makes it on a server that has none.

## Choosing its model
The phone page's `T-3PO model` row shows the model and reasoning level T-3PO's thread runs its next turn on, read from the thread's `modelSelection` in T3's shell. `Change` reads the models the paired server offers from `subscribeServerConfig`, the stream T3 Code's own model picker reads (`client.listModels()`, decoded in `src/t3/models.ts`): every enabled, ready provider's models without the legacy ones, and each model's own reasoning levels. Nothing is hard-coded.

Saving sends the command T3 Code's picker sends for a live thread (`modelSelectionCommandType` in T3's `shared/model.ts`): `thread.model-selection.set` on the same provider, `provider.switch` to another. The thread holds the choice, so any client that finds T-3PO, such as the coming phone gateway, finds it on that model, and no device keeps a copy. A new level on the same model keeps the thread's other options, such as fast mode. Reset T-3PO starts the fresh thread on the old one's model. With no T-3PO yet, saving starts one on the chosen model; before the shell arrives the row cannot save, so it never starts a second.

Proof on the real server, 2026-12-08: the demo T-3PO was told a word on Sonnet 5.5 low, moved to Opus 5.5 low from the phone page in the simulator, and asked for the word. T3 recorded that turn as run by `claude-opus-5-5` and the reply had the word; its input grew from 34.9k to 35.5k tokens, the same session continued. Moved to Codex GPT-6.1-Sol from the page, it answered with the word again in a new Codex session, from T3's handoff. Shots: [`docs/shots/t3po-model/`](shots/t3po-model/).

## Undo
T-3PO's card on Now offers `Undo` first when a live thread was created during T-3PO's latest run and still works. Undo takes back a launch, never finished work: once the thread stops, the row goes and the thread is a card of its own. A tap goes back to Now with `Undoing` in the strip, and the `t3po.undo` driver proves each candidate before touching it. T3 stamps `senderThreadId` on the first message of a thread an agent launches with `t3_thread_launch` (`project/handlers.ts` and `ThreadLaunchService.ts` in T3 0.1.15), and `/transcript` returns it, so a candidate is undone only when that id is T-3PO's. A thread the operator started by hand in the same minute fails the proof and is left alone. The strip then says `Undone`, `Nothing to undo` or `Undo failed`. The reply text is never read. Saying "undo that" makes T-3PO do the same with `t3_thread_interrupt` and `t3_thread_organize` archive, on the thread its own tool call launched.

T-3PO's card stays after an undo, still saying what it started, because settling a thread in T3 also unpins it. Its `Undo` row goes once the thread leaves the shell. Simulator proof: [`docs/shots/t3po2/`](shots/t3po2/).

## The prompt (`src/t3po/prompt.ts`) and why
- The screen comes first: five short plain lines, never long output, every reply ending in a `HUD:` block.
- It never waits. A top-level thread never wakes its launcher, so the old prompt kept T-3PO busy in `t3_thread_wait` until the child ended. Now shows every thread when it stops, so T-3PO launches, replies `Started: <title>` and `in <project>`, and ends its turn, free for the next thing.
- Coding work always becomes a new thread. T3's own agent prompt says to launch threads only when asked, so the prompt says plainly that coding work is that ask.
- It acts on concrete evidence and names its pick: a project's name in the operator's words, or the page, file or feature they name found in a folder (it may search them). Two plausible projects is no reason to ask, since undo is one tap. It asks only when nothing named is in any project. Without "concrete", Sonnet launched "rename the payments module" in a project with no payments code.
- Worktree launch shape: `origin/<default>` when the project's `repositoryIdentity` names a remote, the local branch when it is null (no remote, still git), the root only for a folder that is not git. Sonnet read a null identity as "not a repo" and launched on the root until the prompt said otherwise.
- "When it's done, have it..." is `t3_thread_send` mode `queue`, phrased as from the operator; "tell it to..." is mode `auto`, which steers a running turn. A queued message that did not name the operator was refused by its target.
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

## HUD digest compliance
Method: `scripts/t3po-hud-collect.ts` sent glasses-style messages to demo threads; `scripts/t3po-hud-measure.ts` scores them. Compliant means `extractHud` finds 1 to 4 lines, each at most 48 characters, with nothing after the block. Three sets: easy (8 short turns, all from the glasses), hard (tool-heavy turns after two desk turns without the suffix, including "deploy it" and "show me the diff"), long (one turn of 26 or 27 shell calls).

| Model | easy | hard | long | Median reply |
|---|---|---|---|---|
| Claude Haiku 5.5 | 16/16 | 10/10 | 3/3 | 4.3 s easy |
| Claude Sonnet 5.5 | 16/16 | 10/10 | 3/3 | 5.6 s easy |
| Codex GPT-6.1 Terra | 16/16 | 10/10 | 3/3 | 6.6 s easy |

87/87 on the first suffix, so there was no miss to tune against. Zero in 87 bounds the miss rate below 3.4% (95%, rule of three), below 10% per model. All ASCII. The fixtures in `src/t3po/fixtures/` are `extractHud`'s test data.

## NEXT options
The suffix also asks for up to three `NEXT:` lines under the HUD block: replies the operator would likely send now, in their words, ready to send, never with a name, URL or value they did not give. They become the first rows of the card's menu and of Quick reply (`docs/SPECS.md`, Now and Actions), T-3PO's included, under its `Undo`. The parser is strict: four options, text after them, or an option over 120 characters gives none, and an option holding a placeholder (`<url>`, `[name]`, `...`, a trailing colon) is dropped alone. The HUD block stands either way. A turn that did not come from the glasses has no block; no hidden message is sent to get one.

Measured as the HUD digest was: `t3po-hud-collect.ts` on demo threads, the easy, hard and long sets plus `fail` (a push with no remote, a package that does not exist) and `question` (turns asked to end by asking), two reps (three for long), 37 glasses turns a model. Suffix v3, the one that ships:

| Model | HUD ok | Options present | easy / hard / long / fail / question | Sendable |
|---|---|---|---|---|
| Claude Haiku 5.5 | 29/29 | 34/37 | 16/16, 10/10, 2/3, 2/4, 4/4 | 52/63 (83%) |
| Claude Sonnet 5.5 | 29/29 | 37/37 | 16/16, 10/10, 3/3, 4/4, 4/4 | 77/77 (100%) |
| Claude Opus 5.5 | 29/29 | 32/37 | 16/16, 8/10, 1/3, 3/4, 4/4 | 70/71 (99%) |
| Codex GPT-6.1 Terra | 29/29 | 21/37 | 13/16, 2/10, 0/3, 2/4, 4/4 | 25/30 (83%) |

The block parsed on every turn: of 148, 124 had options, 19 no NEXT block (Terra leaves it out after most finished tool work, as allowed), and 5, all fail turns, only placeholders, which the parser dropped. Sendable is a blind judgement: a fresh Claude Opus 5.5 agent read each turn's request, reply and candidate rows, without the model or which source wrote a row, and marked each `yes` only if the operator could tap it as written and the agent would get a clear instruction that fits the moment (brief and verdicts: `docs/shots/next-rows/blind-v3.json`, `judged-v3.json`). By set: easy 98%, hard 89%, long 91%, question 94%, fail 58%. Fail turns stay the weak spot: where the fix needs something only the operator knows, Haiku and Terra still offer "Use a different package"; Sonnet and Opus offer "Skip the push".

The HUD lines did not get worse: 29/29 on every model with v3. The first wording, v2, had two `too wide` lines on Haiku's easy turns, and so did a same-day control run with the old suffix (3 in 24, the same two prompts), so that was the model, not the suffix. Median easy reply on Haiku: 5.1 s with v3, 5.0 s with the old suffix the same day. v2 judged 91% sendable but 38% on fail turns, by inventing remote URLs and package names; v3 added the "never make up" sentence. Runs, rules written before them, voided runs and the decision: [`docs/shots/next-rows/runs.md`](shots/next-rows/runs.md). Fixtures `hud-v2-*` and `hud-v3-*` are the parser's test data.

### T3 Code's suggestion
On the same turns, T3 Code's suggestion (one extra cached request per completed turn) added nothing on Claude threads: all 41 it made, over v2 and v3, repeated an option the agent had already written, because its suggestion pass reads the reply and picks a `NEXT:` line. The app drops such a repeat. On Codex Terra threads 13 of 18 were not covered, mostly after tool work where Terra wrote no `NEXT:`; judged blind, 6 of those 13 were sendable (46%), against 83% for Terra's own options. Recommendation: turn **Suggest next prompt** off on the server. The menus do not need it: with no suggestion the rows are the agent's replies, the facts rows and Quick reply's phrases, as the tests and journey `next` show.

## What T-3PO cannot do
- Speak with the operator's authority. T3 marks every message T-3PO sends as an agent's, and a target thread can refuse it, as the counter did with 2 of 10 queued follow-ups.
- Answer or approve for a child: it reports the question, and the operator answers on that thread.
- Keep its instructions forever: they are its first message, and compaction can blur them; reset restores them.
- Lose its tag: untagged in T3 Code, it is no longer T-3PO, and `ensureT3po` creates another.
