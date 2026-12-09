# Mic toggle lab: can the mic go back on right after an off?

**Verdict: not in the simulator.** In simulator 0.9.5, an `audioControl(true)` that comes within
about 100 ms of an `audioControl(false)` returning leaves the old capture running beside the new
one. Both captures read the fake mic, and both feed the app. The audio that reaches the ear is
two streams interleaved, so no recogniser reads the name in it. The Even surface now waits
`MIC_SETTLE_MS` (300 ms) after an off before an on. It never sends an off that an on overtakes, so
a cancelled take hands the open mic straight back to the listener. Unverified on glasses
(`docs/ASSUMPTIONS.md`).

## The lab (2026-12-09, bob)

`labs/mic-toggle.html?gap=<ms>` opens the mic, and each tap turns it off, waits the gap, and turns
it on, straight through the bridge. `bun scripts/mic-toggle.ts 0 30 100 300` starts a fresh
simulator per gap with the fake mic, taps, and after each tap counts the simulator's capture
threads (`cpal_alsa_in`). One is right.

| Gap after the off returned | Capture threads after each toggle | Leaked |
|---|---|---|
| 0 ms | 2 3 4 5 6 7 | 6 of 6 |
| 30 ms | 2 1 2 1 2 | 3 of 5 |
| 100 ms | 1 1 1 1 1 | 0 of 5 |
| 200 ms | 1 1 1 1 1 | 0 of 5 |
| 300, 1000, 3000 ms | 1 1 1 1 1 each | 0 of 15 |

Then the gaps the open-ear journey produces, 8 taps each, straight to the bridge as main did, and
through the app's mic port as it does now (`--app`):

| Gap | Straight to the bridge | Through `micControl` |
|---|---|---|
| 0 ms | 2 3 4 2 3 4 5 6 | 1 1 1 1 1 1 1 1 |
| 30 ms | 1 2 3 4 3 2 3 4 | 1 1 1 1 1 1 1 1 |
| 77 ms | 1 1 2 2 1 1 1 2 | 1 1 1 1 1 1 1 1 |
| 169 ms | 1 1 1 1 1 1 1 1 | 1 1 1 1 1 1 1 1 |
| More than one capture | 18 of 32 | 0 of 32 |

The fake mic is not at fault. Recorded directly from the same ALSA device in real time, it gives
the clip back exactly: at 16-bit every 100 ms frame matches at correlation 1.00, and at the 8-bit
the simulator opens (its log: `Audio capture config: channels=1, rate=16000, format=I8`) the
loudness matches the clip's frame for frame.

## How it broke the open-ear journey

`open-ear` failed 12 of 24 runs with main's mic port in this worktree, some with scratch logging in
the ear. With the fix it passed 10 of 10 in a row, and the simulator never held more than one
capture in any of them. It always failed at the same step: the
second "Hey T-3PO", on a thread's screen. The first wake, on the deck, passed every time.

- **The take that wakes ends with the mic off, and the listener turns it back on.** The first wake's
  take ends when its final arrives, which turns the mic off. The tap that sends it brings back the
  screen that listens for the name, which turns the mic on. The ear's log timed both calls in three
  runs: on sent 32 ms after the off returned (failed), 77 ms (passed), 169 ms (passed).
- **In a failing run the simulator kept two captures.** Sampling its threads once a second: one
  capture until the first take ended, then two from that moment to the end of the run. In a
  passing run the old capture stopped and one new one started. The second capture appeared only
  after the second wake's double tap, which turns the mic off and on in the same tick. That was
  too late to matter.
- **Two captures scramble the audio.** The ear received audio at the same rate as with one, 0.69 s
  per second (the simulator passes on about 70% even with one capture, `docs/WAKE.md`). So both
  captures' frames reach the app, each holding every other piece read from the mic. In the
  failing session Parakeet wrote the clip with no name as "A lot of daughters can be anti-met if
  they pass." and the wake clip as nothing. In a passing session it wrote "Run the tests again and
  commit if they pass." and "Hey T-3PO, start a new thread to fix the OO3 direct.".
- **The ear is not at fault.** Each captured session, replayed offline through a fresh spotter with
  the ear's own models, gives the journey's result: the failing capture misses, and the passing
  ones wake. The journey's own audio, sent through the real ear server at real time with no
  simulator (`scripts/open-ear-replay.ts --runs 30`), woke on the thread's screen 30 of 30 times
and never on the stretch with no name.

## The other suspects, ruled out

| Suspect | Evidence |
|---|---|
| The spotter keeps state that cannot hear the next stretch | The replay woke 30 of 30. The failing session's careful read did run on the wake clip, and wrote "" |
| The server's loop: a decode in flight, `spotRead` not called again | The replay goes through `serveEar` and the app's ear client, at real time |
| The session closes and reopens between the clips | One ear session spans both clips in every failing run |
| The thread's screen sends other hints | Every session's start message carried the same hints: `T-3PO` twice |
| Moonshine cannot write this voice's name | True: its quick reads write `83 p.o.`, and the wake rests on Parakeet's careful read. That read wrote the name every time the audio was whole |
| The fake mic or two clips played close | ALSA gives the clip back exactly, and the captured audio is whole until the second capture starts |
| A change since yesterday | Not needed to explain it: the gap between the off and the on decides a run, and it varies run to run. Not tested |
