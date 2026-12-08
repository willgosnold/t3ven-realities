# The ear

Local speech-to-text for the glasses, next to T3 on bob. Moonshine shows words while you speak,
Parakeet writes the final text, Silero VAD hears you stop. Audio never leaves bob.

1. Run `bun ear/main.ts`. The first run downloads 570 MB of models into `~/.cache/t3ven-ear`
   (765 MB unpacked) and makes a secret there. Flags: `--host`, `--port 8765`, `--threads 2`,
   `--silence-ms 2000`, `--hotwords`.
2. Run `bun scripts/ear-check.ts ear/fixtures/*.wav [--hands-free]` to stream fixtures through
   the app's client. For the lab, run `bun scripts/ear-env.ts` and open `/labs/ear.html`.

The app depends on `Transcriber` (`src/voice/transcriber.ts`), protocol in `src/voice/protocol.ts`.
An utterance ends on `end()`, after silence that follows speech, after 8 s of no speech, or at 60 s.

## Numbers and engine choice

60 clips of 1.3 to 6.3 s, 12 developer commands in 5 Piper voices (`scripts/ear-corpus.ts`).
Synthetic speech flatters accuracy. `scripts/ear-bench.ts` replays 100 ms frames on a virtual
clock, configs alternated over 3 rounds, and other processes used 0.2 to 1.6 cores meanwhile.

| Engine | Final after release, clips of 4.5 s+, p50 (worst) | Partials/s | WER |
|---|---|---|---|
| **Moonshine partials, Parakeet final, 2 threads** | **309 ms (427)** | 2.7 | 4.0% |
| Parakeet TDT 0.6B alone | 464 ms (623) | 1.8 | 4.0% |
| whisper.cpp base.en, 12 threads | 578 ms (862) | 1.6 | 6.9% |
| Nemotron 3.5 streaming 0.6B | 286 ms (369) | 3.3 | 10.2% |
| Kroko streaming zipformer | 1 ms (28) | 0.6 | 11.6% |
| Parakeet streaming 560 ms | 4459 ms (10564) | 2.8 | 2.4% |

whisper.cpp small.en took 1.3 to 1.7 s per decode and never entered the rounds. Through the real
service a 6.25 s fixture got its final 387 to 401 ms after release (5 runs). Hands-free, end of
speech to final took 1.44 to 1.57 s at `--silence-ms 1000` and 2.38 to 2.60 s at 2000. Two
threads beat 4 and 8 (388 to 459 ms): a wide pool waits for its slowest thread, so on this shared
machine Parakeet took 259 to 808 ms at 8 threads and 379 to 428 ms at 2. The limit is Parakeet's
encoder: 135, 248 and 382 ms for 2, 4 and 6.25 s of audio.

## Hints

A session sends hints such as project names, thread titles and `T-3PO`. The ear snaps near-misses
to their spelling (`ear/hints.ts`). On 40 clips with 70 names, names spelled right went from 44
with no hints to 51 with the correction pass (the default), and WER from 24.5% to 12.1%. Parakeet
hotwords (`--hotwords`) add 2 more names and about 90 ms of beam search per final. Sound-alikes
still miss, such as "Croco" for Kroko and "Q1" for Qwen.

## Reach it from the phone

A packaged app reaches only fixed HTTPS origins, so serve the ear under T3's name. On bob, run
`tailscale serve --bg --set-path /ear http://127.0.0.1:8765` and point the app at
`wss://bob.tail3b824a.ts.net/ear`. The ear answers on any path, so prefix stripping does not
matter. Whether a packaged build also needs a `wss://` entry in `app.json` is unverified.
