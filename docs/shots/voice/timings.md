# Voice timings

Measured 2026-12-08 on bob in the Even Hub simulator 0.9.5, with the ear (`bun ear/main.ts`,
2 threads, `--silence-ms 2000`) on the same machine and speech fed into the simulator's mic
by `scripts/ear-sim-mic.ts`. Clip: a 3.81 s Piper sentence ("Stop after step three and reply
with the word stopped.") with 300 ms of silence after the speech. Times come from
`Date.now()` logs that were added for the run and then removed: the app logged each voice msg,
each effect, and each paint the bridge confirmed; the mic feeder logged when it wrote the last
frame of the WAV.

## End of speech to the final text on the glasses

| How it ended | Runs | From | To | Time |
|---|---|---|---|---|
| Release (hold, then `long_press_release`) | 5, demo thread on the live server | `voice.end` effect | final painted | 268, 269, 273, 275, 284 ms |
| Release, steering the busy demo thread | 1, live | `voice.end` effect | final painted | 273 ms |
| Tap on the listening page | 1, fake server | `voice.end` effect | final painted | 292 ms |
| Silence, no gesture | 3, live | last WAV frame written | final painted | 3166, 3171, 3176 ms |

The release and tap rows start at the gesture, not at the end of speech: with a release, the
operator's own pause before letting go is part of the wait. The app's own share, from the final
msg to the confirmed paint, was 1 to 3 ms in every run.

The silence row is about 3.47 s from the end of speech (add the clip's 300 ms tail). The same clip
straight into the ear with `bun scripts/ear-check.ts --hands-free` took 2449, 2450 and 2459 ms
from the last loud sample, so the simulator's audio path (FIFO, ALSA, simulator) adds about 1 s.
On real glasses that latency is unknown.

## Tap on Send to the notice

| Server | `Sent` painted | Server reported delivery | `Steered`/`Started` painted |
|---|---|---|---|
| Live, steering the busy demo thread | 4 ms | 72 ms (`Steered`) | 309 ms |
| Fake | 3 ms | 1 ms (`Started`) | under 300 ms |

`Sent` paints with the tap. The delivery word arrives as a notice msg, which paints on the
300 ms data-paint timer, so the timer, not the server, is most of the 309 ms.
