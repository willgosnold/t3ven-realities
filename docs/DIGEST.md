# The digest

When a card on Now stops with a finished or failed turn, the digest service (`digest/`) writes
what happened in at most four lines of 40 characters. No working agent is asked for a summary and
nothing is added to the operator's words. Suggested replies come from T3 Code's own suggestion.

## Rules, written before the runs

The turns: `scripts/digest-collect.ts`, the five sets `docs/T3PO.md` used (easy, hard, long,
fail, question), two reps (three for long), on Claude Haiku, Sonnet and Opus 5.5 and Codex
GPT-6.1 Terra, sent as said with nothing added. A turn that asks with the question tool is an
asking card, which needs no digest, and is left out.

The judge: a fresh Claude Opus 5.5 call per question (`scripts/digest-eval.ts judge`), which sees
the request and the full reply, then the candidates under shuffled letters, never which source or
model wrote one.

1. **Digest against first lines.** Candidates per turn: the reply's first four screen lines (what
   a card shows without a digest), the Haiku digest and the Sonnet digest, each as a card would
   show it (a reply that fits or holds an old block is its own digest; a rejected digest shows
   first lines). A candidate passes a turn when the judge says yes to both: the operator knows
   what happened, and whether they must act. Haiku **clearly beats** first lines when, over the
   turns that need a model call, its pass rate is at least 15 points higher and it is not behind
   on any set by more than one turn. Otherwise the service ships with the model Off, which shows
   first lines, and this file says so.
2. **T3 Code's suggestion.** Per set and per model: present, sendable by the judge, and its
   delay after the run ends. No gate: the decision to use it is made. Where it is silent is
   reported.
3. **The choices lab.** The digest call, on Haiku, may also return up to three choices the reply
   itself offers, in the agent's words. They ship as rows under T3's suggestion only if at least
   95% of them are judged both faithful and sendable, over at least 20 choices. Otherwise the code
   stays out and the numbers stay here.
4. **Delay.** The digest's delay after the turn ends, through the running service on live demo
   threads: median and worst. Reported, no gate: nothing waits on the digest.

## The service

`digest/`, a bun service on bob, port 8794, user unit `t3ven-digest` (`scripts/services.sh`).

- **Read only.** Its own T3 session, `t3ven-digest`, with only `orchestration:read`: a process
  that pipes thread text into a model cannot act on a thread. It is not inside the gateway.
- **Every machine.** With `T3VEN_HUB_TOKEN`, a second session on bob that may list bob's links
  and ask for a credential, it holds a read-only session on every machine bob links to and
  digests its turns exactly as bob's: same model setting, same cache, same API
  (`docs/MACHINES.md`, The services on bob). A digest names its `machine`, the linked T3's
  environment id, and omits it for bob's own. `/v1/status` counts the machines it watches.
- **What it digests.** It watches the shell. A top-level card on Now whose latest run finished or
  failed gets a digest of that run's last reply, read with the request that started the run
  (`client.readLastTurn`). Asking and approval cards, working threads, children and subagents get
  none. A turn that ended over a day ago gets none, so a restart calls the model only for today's
  cards it has no kept digest for.
- **No call when none is needed.** A reply that fits four lines of 40 once its markdown is gone is
  its own digest (`fits`); an old reply's `HUD:` block is its digest (`block`).
- **The call.** `claude -p` once, no tools, no MCP, no settings, no session kept, at the effort
  the phone sets (low by default; medium and high think longer and land later),
  from an empty private folder, through `bash -lc` so the login shell's Claude login is there.
  The reply is untrusted and validated hard (`digestProblem` in `src/digest/digest.ts`): one to
  four lines of plain ASCII, each at most 40 characters, no blank line, no markdown. A reply that
  breaks it gets one retry that says what was wrong, since models do not count characters; a
  second miss is no digest. Nothing is repaired. A CLI that cannot start is logged once.
- **Bounded.** At most two calls at once, newest card first. `/v1/status` counts calls, failures,
  rejections, free digests, queued and running, with no thread text.
- **Cache.** Keyed by machine, thread and run, in memory and in `~/.config/t3ven/digests.json` beside the
  settings (`digest.json`), both mode 0600, so a restart serves the deck's digests again with no
  model call. Restarts are not rare while the app is built: each redeploy used to cost about
  fourteen calls. A digest leaves when its thread leaves T3's shell (archived), when the thread's
  next run replaces it, or a day after it was written; a restart drops any older one it finds. A
  settled card's digest stays until then, so a snoozed card that comes back to Now needs no second
  call. The file is rewritten whole on each change. It holds the operator's summaries, on bob,
  which their rule on the tailnet and bob covers.
- **On disk from the CLI.** Checked for a one-shot call with `--no-session-persistence`: no
  transcript under `~/.claude/projects`, nothing in the working folder, which stays empty. The
  CLI touched one plugin cache file under `~/.claude/plugins/store`, with no thread text in it.
- **API.** `GET /v1/digest?threads=a,b[&machine=<id>]` (absent: bob's own) and `GET /v1/events`
  (server-sent `digest` events, the current ones first, every machine's), each digest
  `{threadId, machine?, runId, lines, source}` with `source` one of `model`, `fits`, `block`. The
  app asks with each thread's machine, and a card shows a digest only of its own machine. `GET` and `PUT /v1/settings` read and set the model (`haiku`,
  `sonnet`, `opus` or `off`) and the effort (`low`, `medium` or `high`); a `PUT` may send either
  or both. The phone page's Models section shows both under Card summaries.
- **Who may read.** The operator's login through Tailscale Serve (`tailnet/trust.ts`), or the
  caller's own T3 bearer token, checked once against T3's `GET /api/auth/session` (it must say
  `authenticated` with the `orchestration:read` scope) and cached by hash for five minutes, or
  thirty seconds when refused. T3 offers that check, so the ear's secret is not needed and
  nothing new is paired. The app sends its session's token; the gateway sends its own over
  loopback. Any of these may also change the model with `PUT /v1/settings`: they all stay on bob
  and the tailnet. `GET /v1/status` alone answers anyone, on purpose: it holds counts and no
  thread text, so `scripts/services.sh status` can read it. Funnel traffic is always refused.
- **Off** means no model call: cards keep their first lines, and replies that fit or hold a
  block still get their free digest.

The app watches the digest of the card on screen and of an open thread (`digest.watch`, a
driver over `src/digest/client.ts`). A card shows the reply's first lines at once and swaps to
the digest when it comes; the thread screen leads the reply with it. The address is a phone
setting, by default `<T3 origin>/digest`, the Tailscale Serve path the operator adds at deploy.
With the service unreachable, slow or Off, every screen is the first lines, as before
(`docs/ASSUMPTIONS.md`, journey `digest-down`). The gateway's `/v1/deck` `lines` come from the
service the same way, over loopback.

## What the runs found

142 finished turns from 20 demo threads: five sets, four models, sent with nothing added (6 more
turns asked with the question tool and are asking cards). Turns: `docs/shots/digest/turns/`.
Candidates, the judge's verdicts and the shuffled letters: `candidates.json`, `judged.json`.
Rerun with `bun scripts/digest-eval.ts candidates|judge|report`.

### 1. The digest against first lines

Only 1 of 142 replies fits four lines of 40, so nearly every card needs a model call. Passing
means the blind judge said yes to both: the operator knows what happened, and whether they must
act.

| Turns needing a call | n | First lines | Haiku digest | Sonnet digest |
|---|---|---|---|---|
| All | 141 | 24 (17%) | 113 (80%) | 130 (92%) |
| easy | 64 | 7 (11%) | 47 (73%) | 56 (88%) |
| hard | 38 | 11 (29%) | 31 (82%) | 36 (95%) |
| long | 12 | 2 (17%) | 12 (100%) | 11 (92%) |
| fail | 16 | 4 (25%) | 15 (94%) | 16 (100%) |
| question | 11 | 0 (0%) | 8 (73%) | 11 (100%) |
| What happened, alone | 141 | 105 (74%) | 130 (92%) | 136 (96%) |
| Whether to act, alone | 141 | 27 (19%) | 119 (84%) | 132 (94%) |

**Decision: Haiku clearly beats first lines** (80% against 17%, ahead on every set), so the
service ships on. First lines nearly always say what happened; what they miss is whether the
operator must act, which sits at the end of a reply. Sonnet is better again (92%).

**The default is Sonnet 5.5**, set at merge by the orchestrator. It passes 92% of turns against
Haiku's 80%, loses its digest after the retry on 5 of 141 turns against Haiku's 10, and costs
about half a second more on a card nothing waits for. Haiku and Opus are choices on the phone
page. Opus was the quickest and was not judged.

Cost per digest, measured in the candidates run (four turns at once): Haiku median 3.2 s, worst
8.8 s, needing the retry on 53 of 141 turns and failing it on 10 (those cards keep their first
lines). Sonnet median 4.2 s, worst 10.2 s, retry on 13, failing 5. The first prompt, without the
five-word rule, the example or the retry, broke the 40-character rule on 115 of 141 Haiku
replies; that round is kept as `candidates-v1.json` and was not judged.

One call at a time on the same 12 turns, the phone page's hints: Haiku median 3.4 s (worst 5.4 s,
17 calls for 12 digests), Sonnet 3.8 s (8.3 s, 12 calls), Opus 1.8 s (2.1 s, 12 calls). Opus is
the quickest because it never needs the retry, and it was not judged here. Haiku costs the least
of the operator's Claude usage, and is one tap away.

**Delay through the service** (`scripts/digest-delay.ts`): the dev service fenced to the demo
tag, on Haiku, while three demo threads ran the easy, hard and fail sets live. Of the digests for
runs that ended during the watch, 9 were timed from the run's end to the event on the stream:
median 2.4 s, worst 3.1 s. The service made 15 digests and rejected 2 after the retry. A card
whose thread starts its next turn before its digest is written leaves the deck, and its job is
dropped, as it should be.

Misses, from the judge: most Haiku failures say what happened and leave out whether anything is
needed ("Race condition explained / ..." for a plain question). One Terra fail turn ("push to the
staging remote") was digested as needing a URL where the judge read the reply as saying the
folder was not a git repo at all.

### 2. T3 Code's suggestion, with the suffix gone

| Model | easy | hard | long | fail | question | Present | Sendable | Delay median / worst |
|---|---|---|---|---|---|---|---|---|
| Claude Haiku 5.5 | 11/16 | 8/10 | 0/3 | 0/4 | 3/4 | 22/37 (59%) | 16/21 (76%) | 2.3 / 3.6 s |
| Claude Sonnet 5.5 | 15/16 | 8/8 | 0/3 | 1/4 | 2/2 | 26/33 (79%) | 17/25 (68%) | 1.6 / 9.5 s |
| Claude Opus 5.5 | 12/16 | 9/10 | 0/3 | 0/4 | 2/2 | 23/35 (66%) | 19/23 (83%) | 0.9 / 1.6 s |
| Codex GPT-6.1 Terra | 16/16 | 10/10 | 0/3 | 4/4 | 4/4 | 34/37 (92%) | 23/34 (68%) | 1.8 / 4.2 s |

Silent: every long turn on every model (Claude Code skips a turn of over 10k uncached tokens),
and nearly every fail turn on Claude. Terra suggests after failures, sometimes inventing what only
the operator knows ("The staging remote is /tmp/staging.git."). The most common row judged not
sendable is `commit this` in a folder that is not a git repository. One Haiku suggestion's
verdict did not parse and is left out. Where it is silent the menus start at `Answer` or `Open`,
and `Talk` says anything.

### 3. The choices lab

Haiku, asked in the same call for up to three choices the reply itself offers: 157 choices on 73
of 142 turns, faithful 135 (86%), faithful and sendable 87 (55%). By set: question 86%, hard 82%,
easy 66%, long 0%, fail 5%. Under the 95% bar, so it does not ship: no choices code is in the
service or the app, only in `scripts/digest-eval.ts`. It did offer choices on all 12 fail and
question turns where T3 was silent, which is where it would help, but on fail turns the choices
were the same invented values the old `NEXT:` lines had.
