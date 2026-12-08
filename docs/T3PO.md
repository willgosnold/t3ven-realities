# T-3PO and the HUD digest

T-3PO is one long-lived T3 thread that the glasses talk to from the home screen. It answers questions, starts coding work as worktree threads in the right project, relays steering, waits, and reports in a `HUD:` block. Code: `src/t3po/`.

## API for a screen author
| Call | Does |
|---|---|
| `withHudSuffix(text)`, `withoutHudSuffix(text)` | Add `HUD_SUFFIX` to a message from the glasses, or take it off one to show it. |
| `extractHud(reply)` | `{ hud: string[] \| null, body }`. Lines are cleaned to ASCII. `outcomeFirst` in `src/hud/text.ts` shows `hud.slice(0, HUD_MAX_LINES)` first. |
| `findT3po(threads, name?)` | The live T-3PO thread from the shell, or null. |
| `ensureT3po(client, { threads, name? })` | Finds T-3PO, or creates, tags and pins it with the standing instructions. Returns `{ threadId, created }`. |
| `resetT3po(client, { threads, name? })` | Launches a fresh T-3PO, then archives every older one. The phone page's Reset T-3PO. |

The app never calls these directly from a screen. A screen returns `{ type: "say", to: { kind: "t3po" }, text }` and the driver in `src/app/drivers.ts` calls `ensureT3po`, adds the suffix and sends. A T-3PO made just then gets the words queued behind its first turn, which reads the instructions. `bun scripts/say.ts t3po "<words>"` runs that driver against the server in `.env.local`, fenced to the demo tag.

Recognition is the thread tag `T-3PO` on a live top-level thread, newest wins. The tag survives a rename, and a thread merely titled T-3PO is not taken for it. A dev checkout uses `<demo tag>: T-3PO` as title and tag, so the dev fence shows it and a real T-3PO stays out of reach. T-3PO lives in T3's "No project" scratch project, which gives it a private folder outside any repo; `client.ensureScratch()` (`projects.ensureScratch`) makes it on a server that has none.

## The prompt (`src/t3po/prompt.ts`) and why
- The screen comes first: five short plain lines, never long output, every reply ending in a `HUD:` block.
- Coding work always becomes a new thread. T3's own agent prompt says to launch threads only when asked, so the prompt says plainly that coding work is that ask.
- It picks a project only on evidence and never launches a thread to go looking (v2). Haiku and Terra launched on the ambiguous request anyway, before and after.
- It spells out the worktree launch shape (v3): Sonnet once omitted it and the child ran on main. It falls back to the root only for a non-git folder, and passes the project's default model, since an omitted model inherits T-3PO's own.
- It waits by calling `t3_thread_wait` again on every timeout. A top-level thread never wakes its launcher (only `delegate_task` children do, and they cannot target another project), so T-3PO stays busy until the child ends. A new message from the operator steers into that wait.
- Relays use `t3_thread_send` with `mode: auto`, which steers a running turn or starts an idle one, and T-3PO does not wait on them.

## Recommended model: Sonnet 5.5, effort low
`scripts/t3po-check.ts`, 21 runs over three prompt versions. Full history: [`docs/shots/t3po/runs.md`](shots/t3po/runs.md); a passing transcript: [`check-sonnet-pass.txt`](shots/t3po/check-sonnet-pass.txt).

| Model | Full passes | Ambiguous asked | Steer relayed | Question, s | hello.txt, s |
|---|---|---|---|---|---|
| Claude Sonnet 5.5, effort low | 9/11 (4/5 on the shipped prompt) | 10/11 | 11/11 | 2.4 to 5.9 | 15.5 to 29.5 |
| Claude Haiku 5.5 | 0/5 | 0/5 | 3/5 | 3.8 to 6.0 | 25.0 to 29.1 |
| Codex GPT-6.1 Terra | 0/5 | 0/5 | 5/5 | 2.3 to 2.6 | 33.0 to 43.0 |

All three answer a question in under 6 s, so routing decides. Haiku and Terra launched on the ambiguous request every time; Haiku twice refused a steer, wrongly judging the tagged counter thread outside its test fence. Sonnet missed once on v2 (no worktree, fixed in v3) and once on v3 (launched on the ambiguous request). Guess: the test fence, which names the demo project as the only place to launch, pulls toward launching, so real use may do better.

## HUD digest compliance
Method: `scripts/t3po-hud-collect.ts` sent glasses-style messages to demo threads; `scripts/t3po-hud-measure.ts` scores them. Compliant means `extractHud` finds 1 to 4 lines, each at most 48 characters, with nothing after the block. Three sets: easy (8 short turns, all from the glasses), hard (tool-heavy turns after two desk turns without the suffix, including "deploy it" and "show me the diff"), long (one turn of 26 or 27 shell calls).

| Model | easy | hard | long | Median reply |
|---|---|---|---|---|
| Claude Haiku 5.5 | 16/16 | 10/10 | 3/3 | 4.3 s easy |
| Claude Sonnet 5.5 | 16/16 | 10/10 | 3/3 | 5.6 s easy |
| Codex GPT-6.1 Terra | 16/16 | 10/10 | 3/3 | 6.6 s easy |

87/87 on the first suffix, so there was no miss to tune against. Zero in 87 bounds the miss rate below 3.4% (95%, rule of three), below 10% per model. All ASCII. The fixtures in `src/t3po/fixtures/` are `extractHud`'s test data.

## What T-3PO cannot do
- Wait without being busy: it holds a turn open while a child runs. Keep its instructions forever: they are its first message, and compaction can blur them; reset restores them.
- Answer or approve for a child: it reports the question, and the operator answers on that thread. Lose its tag: untagged in T3 Code, it is no longer T-3PO, and `ensureT3po` creates another.
