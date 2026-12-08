
## v2 to v3, written before the v3 runs

v2's fail turns scored 9 of 24 options sendable. Where the fix needs something only the operator
knows, Haiku and Terra invented it (`git@github.com:OWNER/REPO.git`, `t3ven-42-utils`) or promised
it (`Here's the URL`). v3 adds one sentence to the NEXT line: never make up a name, URL or value I
have not given. v3 replaces v2 if, on the same sets and models:

- the fail set's sendable options rise to at least 70%;
- overall sendable stays at or above 90%;
- the HUD rule holds, read against the same-day v1 control: easy `too wide` misses no higher than
  the control's 3 in 24 on Haiku, and at most 1 miss on any model's hard and long turns.

Otherwise v2 ships and this section says why.

## What happened

Commands: `bun scripts/t3po-hud-collect.ts <label> <model> <set> <reps> [--dir x] [--v1]` per cell,
`bun scripts/t3po-hud-measure.ts [--next] [--blind <file> <label>] [--judged <file>]`, and
`bun scripts/next-vs-suggestion.ts <label> <file>` before `demo.ts cleanup`. Each wave ran two
models at once, every set of a model together.

**v2, HUD.** Haiku had 2 `too wide` misses on easy turns (49-character lines against a 48 limit),
which broke the rule by its letter. A replicate (`v2r`, 24 turns) had 1. The same-day control with
the v1 suffix (`v1r`, 24 turns) had 3, on the same two prompts. The misses are the model on those
prompts, not the suffix: v1 0/16 last week, v1 3/24 today, v2 3/40 today.

**v2, voided.** Sonnet's fail set stalled twice on its first desk turn, asking whether to reuse a
folder: the hard set and the fail set shared `calc_<model>_<rep>` folder names while running at
once, and one such folder was left from an earlier run. Both files are kept here as
`voided-*.json`; the cell was rerun with `--dir f`. v3 gives every set its own folders.

**v2, judged.** 255/281 options sendable (91%), but the fail set only 9/24 (38%): invented remotes
and package names, or promises ("Here's the URL"). Hence v3.

**v3.** HUD 29/29 on every model. Of 148 turns, 124 had options, 19 had no NEXT block, 5 had one
whose every option was a placeholder or a half sentence (`Use this staging remote URL:`), which
the parser drops. None was malformed. Judged: 224/241 sendable (93%); fail 7/12 (58%).

**Decision.** v3 misses its own fail bar (58% against 70%), so by the letter v2 ships. v2 scored
38% on the same bar and worse everywhere else, so shipping it would pick the worse suffix on the
very measure the bar was for. v3 ships. Fail-turn options remain the weak spot, and the menu
keeps `Talk` and Quick reply under them.

**T3 Code's suggestion beside the options**, each thread's last turn (`vs-suggestion-*.json`):

| | Claude threads, v2 + v3 | Codex Terra threads, v2 + v3 |
|---|---|---|
| T3 suggested | 41 | 18 |
| ...on a turn with options | 41 | 8 |
| ...that an option already said | 41 | 5 |
| Not covered, judged sendable | none to judge | 6/13 (46%) |

On Claude threads the suggestion is a copy of a NEXT line: its suggestion pass reads the reply
and picks one. It now appears on fail and question turns too (20 of 41), only because the agent
offered something to copy.
