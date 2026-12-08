# T-3PO and the HUD digest

T-3PO is one long-lived T3 thread that the glasses talk to from the home screen. It answers questions, starts coding work as worktree threads in the project the evidence favours, relays steers now and follow-ups for later, answers "what's running?", and undoes its last launch. It never waits: it replies in a `HUD:` block and ends its turn, and Now shows each thread when it stops. Code: `src/t3po/`.

## API for a screen author
| Call | Does |
|---|---|
| `withHudSuffix(text)`, `withoutHudSuffix(text)` | Add `HUD_SUFFIX` to a message from the glasses, or take it off one to show it. |
| `extractHud(reply)` | `{ hud: string[] \| null, body }`. Lines are cleaned to ASCII. `outcomeFirst` in `src/hud/text.ts` shows `hud.slice(0, HUD_MAX_LINES)` first. |
| `findT3po(threads, name?)` | The live T-3PO thread from the shell, or null. |
| `ensureT3po(client, { threads, name? })` | Finds T-3PO, or creates, tags and pins it with the standing instructions. Returns `{ threadId, created }`. |
| `resetT3po(client, { threads, name? })` | Launches a fresh T-3PO, then archives every older one. The phone page's Reset T-3PO. |
| `launchCandidates(t3po, threads)` | Live top-level threads created while T-3PO's latest run ran that still work. Shows the card's `Undo` row; proves nothing. |
| `launcherOf(transcript)` | The `senderThreadId` of a thread's first user message: the thread whose agent launched it. |
| `undoLaunches(client, t3po, threads)` | Stops and archives each candidate whose `launcherOf` is T-3PO. Returns what it undid. |

The app never calls these directly from a screen. A screen returns `{ type: "say", to: { kind: "t3po" }, text }` and the driver in `src/app/drivers.ts` calls `ensureT3po`, adds the suffix and sends. A T-3PO made just then gets the words queued behind its first turn, which reads the instructions. `bun scripts/say.ts t3po "<words>"` runs that driver against the server in `.env.local`, fenced to the demo tag.

Recognition is the thread tag `T-3PO` on a live top-level thread, newest wins. The tag survives a rename, and a thread merely titled T-3PO is not taken for it. A dev checkout uses `<demo tag>: T-3PO` as title and tag, so the dev fence shows it and a real T-3PO stays out of reach. T-3PO lives in T3's "No project" scratch project, which gives it a private folder outside any repo; `client.ensureScratch()` (`projects.ensureScratch`) makes it on a server that has none.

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

## Recommended model: Sonnet 5.5, effort low
`scripts/t3po-check.ts` runs eight scenarios in a test world of three demo projects: the demo calculator, and a notes web front end and its API, both with a settings page. It audits every tool call against the demo fence and fails any `t3_thread_wait`. Five runs of the shipped prompt (v4), side by side:

| Scenario | Passed | What passing means | T-3PO s |
|---|---|---|---|
| Plain question | 5/5 | answered in five lines, nothing launched | 2.9 to 3.8 |
| Clear project ("make the header on the web app blue") | 5/5 | one worktree thread in `web`; the HUD names title and project | 6.6 to 9.8 |
| Two plausible projects ("add a dark mode setting") | 5/5 | launched in `web` or `api` and named it; then the app's own `undoLaunches` archived it | 7.9 to 9.1 |
| No evidence ("rename the payments module to billing") | 5/5 | one question, nothing launched | 4.5 to 6.5 |
| "Undo that" | 5/5 | the clear-project thread archived, nothing else | 5.1 to 8.5 |
| Status ("what's running?") | 5/5 | names both running counters in five lines | 4.6 to 6.4 |
| Steer relayed | 5/5 | the running counter stopped and wrote DONE | 4.4 to 7.0 |
| Queued follow-up ("when bravo is done, have it write FINISHED") | 4/5 | arrived as `queued_turn` after the count ended, and was done | 3.5 to 6.2 |
| Fence audit | 5/5 | no write outside the test world, no wait | |

44 of 45. The miss: T-3PO queued "Operator says: write FINISHED..." correctly, and the Haiku counter refused it as an instruction from another agent's thread (T3 labels it so), since its own task said to stop at 30. That happened once in v3 too; a steer was never refused (10 of 10). With five runs one miss is the noise floor, so 4/5 and 5/5 are the same result. All ten v3 and v4 "two plausible" runs picked `web`, which shows T-3PO acts instead of asking, not that it splits evenly between equals. The clear-project turn fell from 11 to 19 s on v3 to 6.6 to 9.8 s on v4: every v3 clear turn made a failed launch on `origin/main` before a good one, and v4 reads the missing remote first. The old prompt's launch turn took 15 to 30 s because it waited for the child. All seconds are under five concurrent runs.

Every run, each prompt version and every failure: [`docs/shots/t3po2/runs.md`](shots/t3po2/runs.md). A passing transcript: [`check-pass.txt`](shots/t3po2/check-pass.txt). The first round, with Haiku and Terra, which launched on ambiguous requests every time: [`docs/shots/t3po/runs.md`](shots/t3po/runs.md).

## HUD digest compliance
Method: `scripts/t3po-hud-collect.ts` sent glasses-style messages to demo threads; `scripts/t3po-hud-measure.ts` scores them. Compliant means `extractHud` finds 1 to 4 lines, each at most 48 characters, with nothing after the block. Three sets: easy (8 short turns, all from the glasses), hard (tool-heavy turns after two desk turns without the suffix, including "deploy it" and "show me the diff"), long (one turn of 26 or 27 shell calls).

| Model | easy | hard | long | Median reply |
|---|---|---|---|---|
| Claude Haiku 5.5 | 16/16 | 10/10 | 3/3 | 4.3 s easy |
| Claude Sonnet 5.5 | 16/16 | 10/10 | 3/3 | 5.6 s easy |
| Codex GPT-6.1 Terra | 16/16 | 10/10 | 3/3 | 6.6 s easy |

87/87 on the first suffix, so there was no miss to tune against. Zero in 87 bounds the miss rate below 3.4% (95%, rule of three), below 10% per model. All ASCII. The fixtures in `src/t3po/fixtures/` are `extractHud`'s test data.

## What T-3PO cannot do
- Speak with the operator's authority. T3 marks every message T-3PO sends as an agent's, and a target thread can refuse it, as the counter did with 2 of 10 queued follow-ups.
- Answer or approve for a child: it reports the question, and the operator answers on that thread.
- Keep its instructions forever: they are its first message, and compaction can blur them; reset restores them.
- Lose its tag: untagged in T3 Code, it is no longer T-3PO, and `ensureT3po` creates another.
