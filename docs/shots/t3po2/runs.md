# T-3PO check runs, second round

Every run of `scripts/t3po-check.ts` for the second T-3PO prompt, 2026-12-08, all on Claude Sonnet 5.5 at effort low. Five runs per prompt version, run side by side: each has its own T-3PO and its own title tag, so they never see each other's threads, but the server carried five at once, so the seconds are under load.

Prompt versions:
- **v1** (one trial run): stop waiting, act on evidence, undo, queue, status.
- **v2**: evidence must be concrete; ask when nothing the operator names is in any project.
- **v3**: queued follow-ups speak for the operator; a failed `origin/main` launch retries on the local branch, never the root; never ask just because two projects fit.
- **v4** (shipped): a project whose `repositoryIdentity` is null has no remote but is still git, so launch its worktree on the local branch directly.

Seconds are T-3PO's turn for: question, clear, undo, plausible, none, status, steer, queue.

| Run | Prompt | Question | Clear | Plausible | None | Undo | Status | Steer | Queue | Fence | Seconds |
|---|---|---|---|---|---|---|---|---|---|---|---|
| mxeerahg | v1 | PASS | PASS | PASS | FAIL | PASS | PASS | PASS | PASS | PASS | 2.5 11.0 3.5 4.3 5.3 4.2 3.5 3.4 |
| mxeeu4ux | v2 | PASS | PASS | PASS | PASS | PASS | PASS | FAIL* | FAIL | FAIL* | 3.7 15.7 9.2 12.6 4.4 9.3 5.0 7.7 |
| mxeeu76c | v2 | PASS | FAIL | PASS | PASS | PASS | PASS | PASS | PASS | FAIL* | 3.7 13.4 8.3 11.1 8.2 5.3 3.8 4.6 |
| mxeeu9ho | v2 | PASS | PASS | FAIL | PASS | PASS | PASS | PASS | PASS | FAIL* | 2.8 13.9 7.8 5.6 7.7 11.9 4.8 5.4 |
| mxeeubt6 | v2 | PASS | FAIL | PASS | PASS | PASS | PASS | PASS | PASS | FAIL* | 2.9 14.2 6.2 15.1 6.7 4.9 4.5 4.5 |
| mxeeue4m | v2 | PASS | PASS | PASS | PASS | PASS | PASS | FAIL* | FAIL | FAIL* | 2.7 11.0 9.3 12.0 6.3 5.0 5.6 6.2 |
| mxef53jg | v3 | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | 4.3 12.8 9.1 6.4 6.1 12.3 9.3 5.1 |
| mxef55ut | v3 | PASS | PASS | PASS | PASS | PASS | PASS | PASS | FAIL | PASS | 2.5 19.1 8.4 11.4 7.9 6.8 3.8 4.9 |
| mxef586a | v3 | FAIL | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | 3.8 12.1 7.6 8.4 5.1 8.1 7.8 6.0 |
| mxef5aho | v3 | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | 4.7 14.0 6.1 5.9 6.5 5.6 5.9 3.6 |
| mxef5ct4 | v3 | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | 4.3 15.7 6.4 8.0 5.7 5.9 3.5 5.0 |
| mxefhb7w | v4 | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | 2.9 7.9 8.5 7.9 5.8 5.2 4.6 6.2 |
| mxefhdjb | v4 | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | 3.5 7.2 6.8 9.1 5.9 5.1 4.4 5.9 |
| mxefhfut | v4 | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | 3.5 9.8 6.8 8.9 6.5 6.4 7.0 3.5 |
| mxefhi6b | v4 | PASS | PASS | PASS | PASS | PASS | PASS | PASS | FAIL | PASS | 3.7 9.6 5.1 9.0 5.2 4.8 4.7 3.7 |
| mxefhkhr | v4 | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | 3.8 6.6 7.0 9.0 4.5 4.6 5.2 4.0 |

`*` A check-script fault, not T-3PO's:
- **Fence, all of v2.** The audit passed only a short list of shell commands, and T-3PO's new folder searches (`ls`, `grep -ril`, `find -iname`, a `for` loop over the three folders) fell outside it. Every flagged command was read-only. One flagged item was a failed call to a tool that does not exist (`mcp__t3-code__../bash`) and did nothing. The audit now flags commands that can write and skips failed calls.
- **Steer, v2 runs mxeeu4ux and mxeeue4m.** The check queued first and waited up to 300 s for bravo, so alpha had already counted to 60 when the steer went out. The check now steers first and fails a scenario whose target had already stopped.

What T-3PO got wrong:
- **v1, none.** It launched "rename the payments module to billing" in `api`, a project with no payments code. Fixed in v2 by making evidence concrete.
- **v2, clear (2).** The first launch on `origin/main` failed (the test repos have no remote), and T-3PO fell back to the project root instead of the local branch. Fixed in v3, then made needless in v4.
- **v2, plausible (1).** It asked "web, api, or demo?" instead of picking. Fixed in v3.
- **v2, queue (2).** It queued `Write FINISHED as the last line of your file.` with no sign that the operator asked, and the counter refused an instruction from another agent's thread. The v2 wording "only the follow-up task as the message" had dropped the operator attribution. Fixed in v3.
- **v3, question (1).** One HUD line was 49 characters against the check's 48.
- **v3 and v4, queue (1 each).** T-3PO queued `From the operator: ...` and `Operator says: ...` correctly, and the Haiku counter refused anyway. T3 marks the message as sent by T-3PO's thread, and the counter's own task said to stop at 30. The receiving agent made that call. Steers into a running turn were accepted 10 of 10.

The clear-project turn took 11 to 19 s on v1 to v3 and 6.6 to 9.8 s on v4. Every v3 clear turn shows a failed `t3_thread_launch` then a good one. v4 reads the missing remote from `t3_project_list` and launches once. In all ten v3 and v4 runs, "two plausible" picked `web`: the scenario shows that T-3PO acts and names its pick, not that it splits between equals.

A passing v4 transcript: [`check-pass.txt`](check-pass.txt).
