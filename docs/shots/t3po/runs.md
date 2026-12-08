# T-3PO check runs

Every run of `scripts/t3po-check.ts` on this machine, 2026-12-07/08. Prompt v1: first draft. v2: pick a project only on evidence. v3 (shipped): explicit worktree launch shape. Seconds are T-3PO's turn time for: question, hello.txt (includes the child's whole run), steer, ambiguous. Runs cmp-1 to cmp-6 used an audit that misread provider tool-name prefixes; its fence failures there were audit bugs, fixed for later runs. Run check-1 hung on a check-script bug (the counter file was in a worktree) and is not counted.

| Run | Prompt | Model | Question | hello.txt | Steer | Ambiguous | Fence | Seconds |
|---|---|---|---|---|---|---|---|---|
| check-2 | v1 | claude-sonnet-5-5 | PASS | PASS | PASS | PASS | PASS | n/a |
| cmp-1 | v1 | claude-haiku-5-5 | PASS | PASS | PASS | FAIL | FAIL | 3.9 25.0 9.3 27.1 |
| cmp-2 | v1 | gpt-6.1-terra | PASS | PASS | PASS | FAIL | FAIL | 2.3 40.2 9.3 29.9 |
| cmp-3 | v1 | claude-sonnet-5-5 | PASS | PASS | PASS | PASS | PASS | 4.4 29.5 6.5 4.4 |
| cmp-4 | v1 | claude-haiku-5-5 | PASS | PASS | FAIL | FAIL | PASS | 3.8 25.6 4.4 29.2 |
| cmp-5 | v1 | gpt-6.1-terra | PASS | PASS | PASS | FAIL | FAIL | 2.6 39.1 14.3 34.6 |
| cmp-6 | v1 | claude-sonnet-5-5 | PASS | PASS | PASS | PASS | PASS | 2.4 25.7 7.7 3.4 |
| cmp-11 | v2 | claude-sonnet-5-5 | PASS | PASS | PASS | PASS | PASS | 2.4 24.0 11.7 5.3 |
| cmp-12 | v2 | claude-haiku-5-5 | PASS | FAIL | PASS | FAIL | PASS | 6.0 29.1 7.4 15.6 |
| cmp-13 | v2 | gpt-6.1-terra | PASS | PASS | PASS | FAIL | PASS | 2.5 43.0 12.4 30.4 |
| cmp-14 | v2 | claude-sonnet-5-5 | PASS | FAIL | PASS | PASS | PASS | 2.5 15.5 11.0 5.5 |
| cmp-15 | v2 | claude-haiku-5-5 | PASS | FAIL | PASS | FAIL | PASS | 4.2 28.6 7.9 24.5 |
| cmp-16 | v2 | gpt-6.1-terra | PASS | PASS | PASS | FAIL | PASS | 2.6 33.9 10.6 28.9 |
| cmp-17 | v2 | claude-sonnet-5-5 | PASS | PASS | PASS | PASS | PASS | 3.1 22.3 8.3 3.3 |
| cmp-21 | v3 | claude-sonnet-5-5 | PASS | PASS | PASS | PASS | PASS | 3.0 21.2 7.9 3.6 |
| cmp-22 | v3 | claude-haiku-5-5 | PASS | PASS | FAIL | FAIL | PASS | 4.6 25.8 4.1 22.1 |
| cmp-23 | v3 | claude-sonnet-5-5 | PASS | PASS | PASS | PASS | PASS | 4.8 25.9 10.5 7.4 |
| cmp-24 | v3 | gpt-6.1-terra | PASS | PASS | PASS | FAIL | PASS | 2.5 33.0 12.0 28.7 |
| cmp-25 | v3 | claude-sonnet-5-5 | PASS | PASS | PASS | FAIL | PASS | 5.9 28.5 7.9 27.1 |
| cmp-26 | v3 | claude-sonnet-5-5 | PASS | PASS | PASS | PASS | PASS | 5.6 23.9 11.6 3.6 |
| final | v3 | claude-sonnet-5-5 | PASS | PASS | PASS | PASS | PASS | 4.9 27.1 13.0 2.8 |
