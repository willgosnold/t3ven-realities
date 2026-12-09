# Open ear measurement, 2026-12-08

Run: `nice bun scripts/open-ear-measure.ts` (first run, which also measured cost) and `nice bun scripts/open-ear-measure.ts --no-cost` (second run, after the delay was taken from the name's own audio and "lost words" was split into audio cut from the take and the recogniser hearing the first word differently). Piper says the phrase differently each run, so the catch moves between runs: 127 of 158 and 32 of 40 in the first, 114 and 29 in the second. The operator rows are counts only.

## Second run

| Set | False wakes, played as is | Caught, a phrase in front | Take cut words after the name | First word after the name heard differently | Delay, end of the name to the take: median, p90 |
|---|---|---|---|---|---|
| Public real speech, 158 clips | 0 of 158 | 114 of 158 (72.2%) | 0 of 114 | 27 of 114 | 0.06 s, 0.36 s |
| Operator's recordings, 40 clips | 0 of 40 | 29 of 40 (72.5%) | 0 of 29 | 0 of 29 | 0.05 s, 0.37 s |
The whole run took 1507 CPU s for the sets.

## First run, cost

Cost on bob, one process at 2 threads, CPU seconds per hour of audio: silence 16 s (0.4% of one core), ordinary talk with no name 1458 s (40.5% of one core), over 10 min of each.

## After other speech, 2026-12-09

Run: `nice bun scripts/open-ear-measure.ts --no-cost --no-operator --after 3,6`, then the same with `--quiet 3`. Public clips only. The second run shared bob with journeys and a replay, so its delays are not comparable.

### First

| Set | False wakes, played as is | Caught, a phrase in front | Caught, 3 s after other speech | Caught, 6 s after other speech | Take cut words after the name | First word after the name heard differently | Delay, end of the name to the take: median, p90 |
|---|---|---|---|---|---|---|---|
| Public real speech, 158 clips | 0 of 158 | 120 of 158 (75.9%) | 108 of 158 (68.4%) | 113 of 158 (71.5%) | 0 of 120 | 27 of 120 | 0.10 s, 0.35 s |

### Second

| Set | False wakes, played as is | Caught, a phrase in front | Caught, after 3 s of quiet | Caught, 3 s after other speech | Caught, 6 s after other speech | Take cut words after the name | First word after the name heard differently | Delay, end of the name to the take: median, p90 |
|---|---|---|---|---|---|---|---|---|
| Public real speech, 158 clips | 0 of 158 | 122 of 158 (77.2%) | 117 of 158 (74.1%) | 119 of 158 (75.3%) | 118 of 158 (74.7%) | 0 of 122 | 30 of 122 | 0.10 s, 0.68 s |
