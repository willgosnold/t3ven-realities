# Quick reply phrases: why T3's history is not read

Quick reply was to learn the operator's own short messages from their T3 threads, read once a day,
and from what the glasses send. The history half does not ship: on bob, the operator almost
never repeats a short message. The glasses half ships. These are counts only. No message text was
printed, kept or committed.

## What the history holds (measured 2026-12-08 on bob)

`bun scripts/measure-phrases.ts` reads the full transcript of every thread that is not a demo
thread: the active shell, the older settled threads and the archived ones. It applies the app's own
rules from `src/hud/phrases.ts` to every message a person typed (`createdBy: user`, from `web` or
`mobile`).

| Count | Value |
|---|---|
| Threads | 99 |
| Messages the operator typed | 205 |
| Four words or fewer | 26 |
| Short and plain enough for a row (six words, 63 bytes, no digit, path or code) | 23 |
| Distinct after near duplicates collapse | 22 |
| Sent more than once | 1 |
| Sent in two or more threads, so a phrase | 1, sent twice |

Most user-role messages in these threads are not the operator's. In the bounded windows of 100
threads, agents wrote 588 (`mcp`, `server`, `provider`) and the operator wrote 156.

A first, cruder count, which kept digits and dropped fewer filler words, found 2 phrases. Either
way, reading history would put one or two rows above the defaults.

## What a daily read would cost

The app would read the bounded window (the last 10 user turns) of the 30 newest threads:

| Requests | JSON parsed | Gzip on the wire | Seconds (3 runs) |
|---|---|---|---|
| 30 | 6.6 MB | 0.73 MB | 0.57 to 0.64 |

The seconds are bob reading its own tailnet address, so they leave out the phone's network. The
bytes do not: 0.73 MB a day over the phone and 6.6 MB of JSON parsed in the WebView. Of 106
threads, 69 have more history than the window holds, so a read deep enough to find old habits would
cost more again.

## What ships

- Every message the glasses send to a thread is kept on the phone with the thread's situation at
  send time: `failed`, `finished`, `stopped` or `working`, from the shell's status
  (`SITUATION` in `src/hud/phrases.ts`). Words to T-3PO and answers to questions are not kept.
- A message sent to two or more threads is a phrase. That rule keeps out a name or a number that
  belongs to one thread, and digits, paths and code are refused outright.
- Quick reply shows T3 Code's suggestion, then phrases with at least two sends in the thread's
  situation, then other phrases by sends, then the defaults, five rows in all.

If the operator's habits change, rerun the script. Reading history would then take a decoder for
the bounded read, a budgeted loop over the newest threads, and an idle timer in `src/app/start.ts`
that calls `remember` with what they return.
