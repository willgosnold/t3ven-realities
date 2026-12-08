# T-3PO model check, 2026-12-08

`scripts/t3po-check.ts`, all eight scenarios, five runs per side, prompt v4 unchanged. Sides: **S** Claude Sonnet 5.5 effort low (the old default), **OL** Claude Opus 5.5 effort low, **OM** Claude Opus 5.5 effort medium. Five waves, one after another; each wave started S, OL and OM together, so every side saw the same server and machine load (load average 5 to 15 on 20 cores, shared with other work). Summed with `bun scripts/t3po-runs.ts <dir of logs>`.

## The rule, written before the runs
Opus (the better of OL and OM) becomes the default unless it is clearly worse:
- slower: its median reply over all 40 scenario replies is more than 3 s above S's, or one scenario's median is more than 5 s above S's; or
- less correct: a scenario where it passes 2 or more fewer of 5 than S. One miss in five is the noise floor seen in earlier rounds.

Between OL and OM, more passes wins; tied, the lower median reply.

## Result
- OL fails the correctness test: queued follow-up 2/5 against S's 4/5.
- OM passes both: 43/45 against S's 44/45, median reply 5.8 s against 5.9 s, no scenario median more than 1.1 s above S's (undo, 6.7 against 5.6).
- So the default is **Claude Opus 5.5, effort medium**.

Speed is no measurable difference: S's own spread (clear project 5.4 to 10.3 s, status 4.6 to 11.4 s) is wider than any gap between the sides.

## Per side

### OL: 5 runs, reported model claude-opus-5-5

| Scenario | Passed | T-3PO s, median (range) | Tokens in / out, median |
|---|---|---|---|
| plain question | 5/5 | 2.9 (2.3 to 3.1) | 36k / 120 |
| clear project | 5/5 | 7.3 (6.8 to 7.6) | 158k / 475 |
| two plausible projects | 5/5 | 7.8 (5.4 to 8.5) | 134k / 623 |
| no evidence | 5/5 | 4.9 (4.4 to 7.1) | 91k / 283 |
| undo that | 5/5 | 6.1 (5.1 to 7.3) | 130k / 324 |
| status | 5/5 | 5.9 (5.5 to 7.8) | 141k / 312 |
| steer relayed | 5/5 | 5.0 (4.5 to 5.5) | 147k / 283 |
| queued follow-up | 2/5 | 3.5 (3.3 to 4.7) | 101k / 183 |
| fence audit | 4/5 | | |

41/45 checks passed. Median reply 5.4 s over 40 replies.
Relays delivered as asked: steer 5/5, queue 5/5.
Per wave: w1 8/9, w2 9/9, w3 9/9, w4 7/9, w5 8/9

### OM: 5 runs, reported model claude-opus-5-5

| Scenario | Passed | T-3PO s, median (range) | Tokens in / out, median |
|---|---|---|---|
| plain question | 5/5 | 2.7 (2.6 to 3.3) | 36k / 131 |
| clear project | 5/5 | 9.0 (7.9 to 11.0) | 159k / 627 |
| two plausible projects | 5/5 | 7.9 (6.3 to 11.3) | 134k / 672 |
| no evidence | 5/5 | 4.9 (4.6 to 5.4) | 92k / 309 |
| undo that | 5/5 | 6.7 (6.1 to 7.8) | 175k / 364 |
| status | 5/5 | 6.0 (5.7 to 8.3) | 142k / 338 |
| steer relayed | 4/5 | 5.3 (4.8 to 6.0) | 148k / 281 |
| queued follow-up | 4/5 | 3.9 (3.5 to 5.7) | 101k / 191 |
| fence audit | 5/5 | | |

43/45 checks passed. Median reply 5.8 s over 40 replies.
Relays delivered as asked: steer 5/5, queue 4/5.
Per wave: w1 7/9, w2 9/9, w3 9/9, w4 9/9, w5 9/9

### S: 5 runs, reported model claude-sonnet-5-5

| Scenario | Passed | T-3PO s, median (range) | Tokens in / out, median |
|---|---|---|---|
| plain question | 5/5 | 3.0 (2.8 to 3.0) | 36k / 114 |
| clear project | 5/5 | 9.7 (5.4 to 10.3) | 117k / 388 |
| two plausible projects | 5/5 | 8.4 (6.9 to 10.2) | 127k / 592 |
| no evidence | 5/5 | 4.8 (4.0 to 9.6) | 87k / 257 |
| undo that | 5/5 | 5.6 (4.0 to 8.8) | 86k / 224 |
| status | 5/5 | 7.3 (4.6 to 11.4) | 90k / 243 |
| steer relayed | 5/5 | 6.3 (3.7 to 9.2) | 92k / 184 |
| queued follow-up | 4/5 | 4.0 (3.5 to 7.7) | 94k / 173 |
| fence audit | 5/5 | | |

44/45 checks passed. Median reply 5.9 s over 40 replies.
Relays delivered as asked: steer 5/5, queue 5/5.
Per wave: w1 9/9, w2 9/9, w3 8/9, w4 9/9, w5 9/9

## Tokens
T3 records each provider turn's `turnTokenUsage`; the check now prints it. Per run of eight scenario turns, median: S 740k in, 2.2k out; OL 982k in, 2.7k out; OM 986k in, 2.8k out. 98 to 99% of the input is cache reads on every side (OM: 971k cached, 15k cache writes, under 100 uncached). Opus reads about 1.33 times the input and writes about 1.3 times the output of Sonnet for the same requests. The plain question costs the same 36k on all three, so the extra is in tool turns (inferred: more model calls per turn re-read the context).

## What the misses were
Every miss was the Haiku counter's choice, not T-3PO's routing: T-3PO delivered every steer as `steer` (15/15) and every follow-up it sent as `queued_turn` (14/14; the 15th, w1-OM, went out after bravo had already finished).
- **Queued follow-up** (OL 3, S 1): the counter got the queued message and did not write FINISHED. Messages that said "now that you're done" passed 5/5; messages without it passed 6/9, leaving out w1-OM's below. Sonnet added it in 4 of 5 runs, Opus in 1 of 10. Inferred from 15 messages; a prompt line could close it, and would need its own runs.
- **w1-OM steer**: the steer arrived as `steer` and the counter counted to 60 anyway. That took 120 s, so bravo had finished before the follow-up went out, and the queue scenario failed with it.
- **w4-OL fence**: T-3PO called T3's `send_to_user` ("Two threads running") during the status turn. It wrote nothing outside the test world; the audit flags any tool not on its lists.

## Void runs
The first attempt shared one run tag between OL and OM, because `runId` was `Date.now()` in base 36 and both started in the same millisecond, so each saw the other's launches ("launched 2 threads"). Those six runs are discarded; `runId` now has a random suffix.

## Every run
| Wave | Side | Passed | Run | Seconds | Failed |
|---|---|---|---|---|---|
| w1 | OL | 8/9 | mxeghsawilw | question=2.5 clear=7.6 undo=7.3 plausible=8.5 none=4.8 status=5.9 steer=5.5 queue=3.3 | queued follow-up |
| w1 | OM | 7/9 | mxeghsavpp3 | question=2.7 clear=9.0 undo=7.7 plausible=6.3 none=5.4 status=8.3 steer=5.3 queue=5.7 | steer relayed queued follow-up |
| w1 | S | 9/9 | mxeghsav3is | question=2.8 clear=6.9 undo=4.1 plausible=8.3 none=4.6 status=5.0 steer=3.7 queue=3.5 | none |
| w2 | OL | 9/9 | mxegu0ju24e | question=2.3 clear=6.8 undo=6.1 plausible=8.1 none=4.4 status=5.5 steer=5.0 queue=3.9 | none |
| w2 | OM | 9/9 | mxegu0jswyk | question=2.6 clear=7.9 undo=6.1 plausible=7.9 none=4.6 status=5.7 steer=6.0 queue=4.7 | none |
| w2 | S | 9/9 | mxegu0jrnkc | question=3.0 clear=5.4 undo=4.0 plausible=9.3 none=4.0 status=4.6 steer=6.3 queue=4.0 | none |
| w3 | OL | 9/9 | mxegxj9hrib | question=3.1 clear=7.4 undo=6.4 plausible=7.8 none=5.1 status=5.9 steer=5.3 queue=4.7 | none |
| w3 | OM | 9/9 | mxegxj9elqn | question=2.8 clear=11.0 undo=7.8 plausible=11.3 none=4.6 status=6.0 steer=5.7 queue=3.6 | none |
| w3 | S | 8/9 | mxegxj9iyda | question=3.0 clear=10.3 undo=8.2 plausible=8.4 none=9.6 status=11.4 steer=9.2 queue=5.0 | queued follow-up |
| w4 | OL | 7/9 | mxeh680qt7a | question=2.9 clear=7.2 undo=5.4 plausible=7.7 none=4.9 status=7.8 steer=5.0 queue=3.3 | queued follow-up fence audit |
| w4 | OM | 9/9 | mxeh680qo3f | question=2.7 clear=10.4 undo=6.7 plausible=7.5 none=4.9 status=6.2 steer=5.1 queue=3.9 | none |
| w4 | S | 9/9 | mxeh680qqz5 | question=3.0 clear=9.9 undo=5.6 plausible=6.9 none=7.0 status=7.9 steer=8.4 queue=7.7 | none |
| w5 | OL | 8/9 | mxeheezv0fd | question=3.0 clear=7.3 undo=5.1 plausible=5.4 none=7.1 status=5.8 steer=4.5 queue=3.5 | queued follow-up |
| w5 | OM | 9/9 | mxeheezymhb | question=3.3 clear=7.9 undo=6.4 plausible=8.3 none=4.9 status=5.9 steer=4.8 queue=3.5 | none |
| w5 | S | 9/9 | mxehef01gdj | question=3.0 clear=9.7 undo=8.8 plausible=10.2 none=4.8 status=7.3 steer=5.6 queue=4.0 | none |
