# The ear

Local speech-to-text for the glasses, next to T3 on bob. Moonshine shows words while you speak,
Parakeet writes the final text, Silero VAD hears you stop, and Claude Haiku corrects the final a
second later for words bound to a thread. Audio never leaves bob; the final's text goes to
Anthropic through the Claude Code CLI for the correction.

1. Run `bun ear/main.ts`. The first run downloads 570 MB of models into `~/.cache/t3ven-ear`
   (765 MB unpacked) and makes a secret there. Flags: `--host`, `--port 8765`, `--engine parakeet`,
   `--threads 2`, `--silence-ms 2000`, `--hotwords`, `--no-revise`.
2. Run `bun scripts/ear-check.ts ear/fixtures/*.wav [--hands-free] [--revise]` to stream fixtures
   through the app's client. For the lab, run `bun scripts/ear-env.ts` and open `/labs/ear.html`.

The app depends on `Transcriber` (`src/voice/transcriber.ts`), protocol in `src/voice/protocol.ts`.
An utterance ends on `end()`, after silence that follows speech, after 8 s of no speech, or at 60 s.

## Engines

`--engine` picks the model that writes the final, a key of `FINALS` in `ear/engine.ts`:
`parakeet` (the default) or `parakeet-unified`. Partials, end of speech and hints are shared. A
hosted engine would be one more entry whose decode calls its API with a key; the app would not
change. None is built: there is no key to test one with. Wispr Flow's API is closed to new
partners, and OpenWhispr wraps the Whisper and Parakeet models measured below.

## Record your own voice

Open `https://bob.tail3b824a.ts.net/ear/record` in Chrome on the phone, paste the ear's secret
once (GO-LIVE step 11 shows it as a QR code), and read the 40 sentences in
`src/labs/ear/sentences.ts`: tap, read, tap. About three minutes. Each recording goes to
`~/.local/share/t3ven-ear/corpus` on bob, owner-only, and never into git or a log. From then on
`bun scripts/ear-bench.ts` scores your voice instead of the public stand-in, with the session
vocabulary as hints; add `--engine parakeet-unified` to compare the runner-up.

![The recorder on a phone](shots/ear2/03-recorder.png)

## Real speech

Until there are recordings, `scripts/ear-public.py` builds the stand-in: 79 utterances of real
human speech, each clean and noisy (room echo RT60 0.4 s with the direct sound 6 dB above it,
then babble from four other clips at 10 dB SNR), 158 clips, median 4 s. Read speech: 47 VCTK
sentences (CC-BY 4.0) from speakers of 26 accents, from Scottish and Kenyan to Indian and
Vietnamese. Conversation: 32 EdAcc turns (CC-BY-SA 4.0). `scripts/ear-score.ts` scores both sides
the same way: numbers as words, contractions written out, fillers dropped.

The old number, 3.8% WER on Piper voices (4.0% with the old scorer), is the clean end: the
default scores 0.6% on clean read speech, 13.7% on noisy read speech, 16.5% on clean
conversation and 47.4% on noisy conversation, 21.4% in all.

| Engine (int8 on bob's CPU) | WER all | Read | Read, noisy | Talk | Talk, noisy | Names of 170 | Final after release, 6 s | |
|---|---|---|---|---|---|---|---|---|
| **Parakeet TDT 0.6B v2, Moonshine partials** | **21.4%** | 0.6% | 13.7% | 16.5% | 47.4% | **140** | **383 ms** | default |
| Parakeet unified 0.6B (NVIDIA, Apr 2026) | 21.3% | 0.3% | 7.7% | 16.7% | 51.4% | 141 | 374 ms | `--engine parakeet-unified` |
| Parakeet TDT 0.6B v3 | 27.0% | 0.6% | 28.2% | 18.2% | 54.3% | 140 | 379 ms | dropped |
| Qwen3-ASR 0.6B, 4 threads | 19.9% | 3.7% | 7.4% | 18.2% | 42.8% | 137 | 1240 ms | dropped: over budget |
| Whisper large-v3-turbo q5_0, hints as prompt | 17.5% | 0.9% | 7.1% | 17.5% | 37.4% | - | 3828 ms | dropped: 4x over |
| distil-large-v3.5 q5_0, hints as prompt | 23.0% | 10.8% | 21.1% | 19.4% | 37.0% | - | 4206 ms | dropped: 4x over |

The budget is a final within 1.0 s of release for a 6 s utterance, at the median. Latency is the
median over the 34 clips of 5 to 7.5 s; for the four sherpa engines it is the median of three
rounds run in turn, with 0.5 to 4.4 cores busy elsewhere. Names are from the names corpus below.

- **The default stays.** Unified against v2, paired over clips: -0.1 WER points, 95% bootstrap
  interval -4.2 to +3.9, so no measurable difference in all. Unified wins noisy read speech (-6.0,
  interval -13.2 to -0.6) and loses noisy talk by 4.0 points in a wide interval. The operator's
  recordings will settle it, so unified stays one flag away.
- **Whisper is the most accurate in noise and four times too slow.** whisper.cpp spends 2.4 s
  (`-ac 384`) to 3.9 s (`-ac 640`) per run in the 32-layer encoder at 12 threads; the full 30 s
  window took 6.6 to 8.3 s. distil-large-v3.5 shares that encoder (4.6 s a run), and with the
  shortened window it repeats whole sentences, which is most of its 10.8% on read speech. It was
  not rerun at full window, since that only makes the encoder slower.
- **Qwen3-ASR** decodes token by token with a 0.6B language model: 1.1 to 1.3 s at 6 s. It takes
  hints only when it is built, about 3 s, and with them still wrote "OpenEERClient.ts".
- **What limits Parakeet** is still its encoder, about 380 ms for 6 s of audio at 2 threads.
- Noisy conversation is the hardest set for every engine: the babble is other people talking.

## Names

A session's hints were project names and thread titles. They now also hold the threads'
branches, the files and identifiers in their recent work, and names in the operator's own
messages (`src/voice/vocabulary.ts`): only code-shaped words (`earClient.ts`, `MAX_HINTS`,
`feat/ear2`, `t3ven-realities`) and capitalized names (`Jarvis`), never a plain word. The ear
snaps near-misses to them (`ear/hints.ts`), from how they are said ("ear client dot ts",
"feat slash ear two", "max hints"). A file name matches only with its extension heard, so
"opens" never becomes `open.ts`.

The names corpus is the recorder's 40 sentences in 5 Piper voices (`bun scripts/ear-corpus.ts
--named`), 200 clips with 170 mentions of names, and a session of 102 hints of which most are
names nobody says (`SESSION` in `src/labs/ear/sentences.ts`).

| Hints | Names right | WER |
|---|---|---|
| None | 100 of 170 | 16.6% |
| Titles: what the app sent before | 113 | 13.1% |
| Vocabulary | 140 | 10.6% |
| Vocabulary, then the correction | 161 | 6.3% |

With the vocabulary on the 158 real-speech clips no final changed, and the Piper commands stay at
3.8%: no false snaps. The match costs 2.6 ms for a 25-word final with 102 hints. What it leaves
are sound-alikes: "Q1 eval" for Qwen eval, "Sherpa Unk's" for sherpa-onnx, "my.files" for
dotfiles, "Kaiku" for Haiku.

## Correction

For words to a thread, the ear sends the final at once and then a revision: Claude Haiku 5.5
rewrites it with the session vocabulary and the thread's last lines, fixing misheard names and
jargon, punctuation and fillers, and adding nothing (`ear/revise.ts`). The screen replaces the
text in place; a tap sends what is shown. A revision later than 1.5 s is dropped. Words to T-3PO
skip it, since T-3PO is itself a model with the thread list.

A cold CLI call takes 4 to 6 s, so one process waits for the next utterance, started and primed
with a throwaway turn, and is replaced after it. A reply that spans lines or is more than a word
longer than the final is refused, and the hints snap the reply again (it wrote `T3PO`).

| Measured on | Clips better, worse | WER, raw to shown | Names | Took, p50 / p90 | Dropped |
|---|---|---|---|---|---|
| Names corpus, the shipped reviser | 25, 0 of 80 | 9.1% to 4.6% | 60 to 66 of 68 | 994 / 1126 ms | 1 |
| Names corpus, same contract | 59, 0 of 200 | 10.6% to 6.3% | 140 to 161 of 170 | 975 / 1143 ms | 6 |
| Real speech, no vocabulary | 4, 9 of 158 | 21.4% to 22.0% | - | 1039 / 1462 ms | 14 |
| The service, 6.25 s fixture | | | | 1026 ms median of 9 | 1 of 10 |

It ships because it fixes names without breaking any and adds under a second at the median on
the names corpus. On real speech without names it changes little, and the losses are dropped
false starts that the verbatim references keep. Through the service it took 949 to 1166 ms.
The one miss came first after 16 idle minutes; its cause is not found, since a process left idle
12 minutes still answered in 1159 ms. A missed revision leaves the raw final on screen. What
limits it is Anthropic's time to first token through the CLI: a warm turn with a ten-word prompt
takes about 950 ms.

Tried and dropped: a cold CLI per utterance (4.4 to 6.0 s); the default effort, which thinks
(1.3 to 3.3 s a first turn); `MAX_THINKING_TOKENS=0`, which still thought (2.0 to 4.8 s); asking for the text
inside tags, which made refusals explicit but cost 400 ms every time (1371 to 1436 ms against 966
to 977 ms, three interleaved pairs of 12 clips).

![Raw final](shots/ear2/01-raw-final.png) ![A second later, corrected](shots/ear2/02-revised.png)

### Choosing the model

The correction's model, its effort and Off are rows of the phone page's Models section. They live
in the ear's `settings.json` beside its models (mode 0600), read and set at `.../settings` with
the ear's secret, and a change applies from the next utterance. The engine that writes finals is
a row too; it applies when the ear restarts, since loading another final model takes seconds and
about 600 MB, and only engines already on disk are offered.

Measured 2026-12-08 on the names corpus, 200 clips with the session vocabulary, Parakeet finals
(146 of 170 names right raw), low effort, the three models run at once
(`bun scripts/ear-correct.ts runs.json --vocabulary --model <m>`):

| Model | Took, p50 / p90 / worst | Dropped at 1.5 s | Names shown | Names if none dropped | Clips better, worse |
|---|---|---|---|---|---|
| Haiku 5.5 (default) | 1000 / 1164 / 1688 ms | 4 | 164 of 170 | 164 | 65, 2 |
| Sonnet 5.5 | 1386 / 2881 / 3930 ms | 96 | 154 of 170 | 166 | 52, 0 |
| Opus 5.5 | 1067 / 1716 / 4171 ms | 33 | 166 of 170 | 170 | 63, 0 |

The cutoff stays at 1.5 s for every model. A revision lands under the operator's eyes on the
confirm page, and past 1.5 s they may already be reading or tapping; text that changes then is
worse than a raw final. Sonnet misses it half the time, so its row says so; Opus mostly makes it
and got every name right when kept, so it is a fair pick for a name-heavy day. Haiku stays the
default: nearly every correction lands in time, at the least cost.

## T3 Code's own speech

T3 Code v0.1.15-nightly has speech-to-text of its own: `/ws/voice`, run on bob with Parakeet
unified 0.6B (Q8 GGUF), and a cleanup request that rewrites a transcript with a language model.
`src/t3/speech.ts` puts it behind the same `Transcriber` as the ear. The voice setting
(`t3ven.voice.v1`) picks who transcribes, `speech`: `ear` or `t3`, and with `t3` who corrects,
`correctedBy`: the ear or T3. The default is the ear.

### Rules, written before the runs

The arms: **A** the ear as shipped (Moonshine partials, Parakeet TDT v2 final, the ear's
correction with the vocabulary and thread lines); **B** T3 with no words; **C** T3 with the
session vocabulary as custom words and hints; **D** C then T3's cleanup at its default prompt;
**E** C then the ear's correction. Each clip runs live, one at a time at real-time speed, through
the app's own `Transcriber`. Accuracy is scored on what the screen ends on: the correction when it
lands within the 1.5 s cutoff, else the final.

T3 is the better default only if all of these hold against A:

1. **Real speech.** On the 158 clips, the paired WER difference has its 95% bootstrap upper bound
   at or below +1 point. Better means the whole interval is below zero.
2. **Names.** No more than 5 fewer of the 170 names right.
3. **Speed.** Final text within 1.0 s of release at the median for 5 to 7.5 s clips, and first
   words on screen within 1.5 s of the start of speech at the median, measured with T3 and the ear
   interleaved clip by clip.
4. **Correction.** At least 90% of corrections land within the cutoff, or it counts as no
   correction.
5. **It wins something measurable**: rule 1, rule 2 by more than 5 names, or rule 3 by more than
   the run-to-run spread.

A tie goes to the ear: it is what runs today, and T3 serves one take at a time, shared with the
operator's own dictation at the desk.

### What the runs found

**Keep the ear as the default.** On the operator's own voice it writes 3.4% WER and 34 of 34
names. T3 with our words writes 10.5% and 28 (+7.1 points, interval 3.1 to 11.2). The best T3
setup, T3's speech with the ear's correction, writes 5.2% and 32 (+1.8, interval -0.8 to 4.8,
inside the noise of 40 clips). T3's first words reach the screen 2.2 s after speech starts
against the ear's 0.5 s, and its cleanup takes 2.2 s, so every cleanup misses the 1.5 s cutoff.
On the names corpus T3 with the ear's correction ties on names (162 of 170 against 161) and still
needs the ear running, so it wins nothing the rules count, and it shares one take at a time with
the operator's desk dictation. What T3 does better is noisy read speech (6.0% against 12.8%) and a
calmer screen (4 changes a take against 15): worth a setting, not the default.

The operator's 40 recordings, 34 names, read in place on bob and never copied (no transcript of
them is kept anywhere but owner-only files there). Paired difference from A in WER points, with a
95% bootstrap interval over clips:

| Arm | WER shown | Names of 34 | Against A |
|---|---|---|---|
| **A** the ear | **3.4%** (8.9% raw) | **34** (31 raw) | |
| **B** T3, no words | 15.0% | 20 | +11.5 (6.8 to 16.6) |
| **C** T3, our words without file names | 10.5% | 28 | +7.1 (3.1 to 11.2) |
| **D** C, then T3's cleanup | 10.5%: all 40 late (8.7% if waited for) | 28 (29) | +7.1 (3.1 to 11.2) |
| **E** C, then the ear's correction | 5.2% | 32 | +1.8 (-0.8 to 4.8) |

The public clips (WER shown) and the names corpus (WER and names shown):

| Arm | Real speech | Read | Read, noisy | Talk | Talk, noisy | Names of 170 | Names corpus |
|---|---|---|---|---|---|---|---|
| **A** the ear | 22.0% | 0.6% | 12.8% | 18.2% | 48.2% | **161** | **7.0%** |
| **B** T3, no words | 21.0% | 0.3% | 6.0% | 15.4% | 52.8% | 108 | 16.4% |
| **C** T3, all our words | 21.6% | 0.3% | 6.3% | 16.7% | 53.2% | 129 | 19.0% |
| C without file names (ships) | 21.1% | 0.3% | 6.0% | 15.4% | 53.0% | 129 | 14.0% |
| **D** C, then T3's cleanup | as C: 150 of 158 and 200 of 200 late | | | | | 129 (144 if waited) | 19.0% (15.8%) |
| **E** C, then the ear's correction | 22.0% | 0.3% | 6.6% | 17.7% | 53.4% | 158 | 15.2% |
| E on C without file names | | | | | | 162 | 9.8% |

On real speech no arm differs measurably from A: C without file names is -0.9 points, interval
-4.7 to 3.9. T3 wins noisy read speech (B -6.8, -14.2 to -0.3) and loses noisy talk by 4.6 in a
wide interval. On the names corpus every T3 arm is worse than A in WER (E without file names
+2.8, 1.2 to 4.5).

Timing, with T3 and the ear interleaved clip by clip on the 34 public clips of 5 to 7.5 s, three
rounds, medians (p90). The spread between rounds is in brackets.

| | First words after speech starts | Final after release | Final after speech ends | Screen changes a take | Correction lands after the final |
|---|---|---|---|---|---|
| Ear | 543 ms (1078) [542 to 543] | 372 ms (476) [348 to 384] | 871 ms | 15 | its own: 1022 ms (1168) |
| T3 | 2155 ms (3114) [2154 to 2164] | 484 ms (608) [478 to 490] | 988 ms | 4 | T3's cleanup: 2.0 to 2.4 s (2.5 to 3.3 s); the ear's: 1.0 s (1.1 s) |

T3 writes its first words about once a second, as whole committed chunks, so they come late and
change little. The ear shows Moonshine's guess every 300 ms.

Against the rules: 1 is not met (no interval excludes zero, and the upper bounds pass +1); 2 is
met by E (162 against 161) and failed by B, C and D; 3 is met for the final (484 ms) and failed
for first words (2155 ms); 4 is failed by D (0% in time) and met by E (99%); 5 is not met.

**What T3 does with a custom word.** On bob's Parakeet unified it only rewrites the text, in
partials and the final: the model takes no vocabulary, so nothing biases recognition. A term
snaps any near-miss by edit distance and soundex (`customWords.ts`, threshold 0.18), and an
alias is replaced by its term. Hints are recognition only, so on this model they do nothing.
Probed with one clip: the term `commitz` turned "commit" into "commitz" and `agains` turned
"again" into "agains"; the alias `commit` for `KOMMIT` wrote "KOMMIT"; the hint `Tesst` changed
nothing. A term has no rule that the extension be heard, so file names snap plain words: "start"
became `start.ts`, "folder" `filter.ts`, "friends" `frame.ts`. Leaving file names out cost no
name and took real speech from 21.6% to 21.1% (-0.5, -0.9 to -0.1) and the names corpus from
19.0% to 14.0%, so `src/t3/speech.ts` sends none. Two spellings equal ignoring case make T3
refuse the whole take, so it drops repeats.

**Aliases.** Twelve names T3 missed with no words, with what it wrote for them in two voices as
aliases, tested on the other three voices: the 42 mentions of those names went from 20 right
with no words to 28 with the terms and 29 with terms and aliases. One fixed, none broken. A
recognizer's misspellings change from voice to voice, so aliases learned elsewhere rarely recur;
whether one speaker's own repeat is a guess, since the operator's corpus holds one take of each
sentence.

**Spoken corrections and lists.** None of the corpora has one, so `ear-corpus.ts --cleanup`
makes ten (five self-corrections such as "make it forty two, sorry, twenty four", five dictated
lists) in two Piper voices. T3's cleanup resolved 6 of 10 corrections and wrote 8 of 10 lists;
it missed both "first, second, third" lists and once added a word nobody said ("fourth"). The
ear's correction keeps every word by design and did neither. T3's took 2.4 s at the median, so
on glasses all 20 would land after the cutoff. Not worth having there: the agent reads "42,
sorry, 24" as well as "24", a list costs lines on a 288 px screen, and waiting 2.4 s for it is
worse than either.

**T3's cleanup model.** The operator's settings name no cleanup model and no text generation
model, so T3 uses its default, Codex `gpt-6-luna` at low effort (T3's trace shows
`CodexTextGeneration`; the model is inferred from the default in `packages/contracts`). One
cleanup takes 2.0 to 2.4 s at the median and 2.5 to 3.3 s at p90, 6.2 s at worst, nearly all of
it the `codex` process (2527 of 2540 ms in one trace).

**On bob.** T3's `__speech-worker` holds 1.43 to 1.47 GB and uses 1.2 to 1.8 cores at the median
while a take streams, with bursts to 6 to 8. The ear holds 1.74 GB and uses 2.2 cores with
corrections on, at most 3.3. T3 loads its model on first use and drops it after 15 idle minutes
(the operator's setting). Two takes started at once: the second is refused at its start with the
same "Live transcription failed" T3 sends for any failure, and the glasses would say `The ear
failed`. A glasses take and the operator's desk dictation block each other the same way.

**What breaks first if T3 changes it.** The start frame, whose options are a strict schema with
four required fields and unique spellings, so any change refuses every take with the generic
error (`speechOptions`). The audio, float32 in -1 to 1 at 16 kHz and at most 64,000 bytes a
frame (`float32Of`). The `media` socket ticket and the update's `committed` and `tentative`
(`mediaTicket`, `decodeEvent`). The ear owns its protocol and stays the fallback.

The runs: B, C and A one at a time on 2026-12-08 at load 7 to 12 from other work; A on the names
corpus again after the deployed ear restarted mid-run (139 and 161 names, against 140 and 160).
T3's finals are deterministic: two runs over the operator's clips gave the same 40 finals.

## How the numbers are made

    uv run scripts/ear-public.py                      # the real-speech stand-in, 22 MB
    bun scripts/ear-corpus.ts --named                 # the names corpus, Piper voices
    RUNS=/tmp/runs.json bun scripts/ear-bench.ts --engine parakeet --corpus public
    bun scripts/ear-bench.ts --corpus named --hints titles      # none, titles or vocabulary
    bun scripts/ear-correct.ts /tmp/runs.json --vocabulary
    RUNS=/tmp/t3.json bun scripts/ear-bench.ts --engine t3 --corpus public --hints no-files   # live, real time
    bun scripts/ear-bench.ts --engine t3,ear --corpus public --min-seconds 5 --max-seconds 7.5 --rounds 3
    bun scripts/ear-correct.ts /tmp/t3.json --vocabulary --t3       # T3's cleanup instead of the ear's
    bun scripts/ear-pair.ts /tmp/a.json /tmp/b.json --a shown --b shown   # paired, with an interval

`scripts/ear-bench.ts` replays 100 ms frames on a virtual clock with the engine the service
runs. Greedy decodes are deterministic, so accuracy comes from one run; latency from rounds with
the engines alternated. Candidate models lived on bob's RAM disk and were deleted after.

## Before this round

The first bake-off, on Piper voices: Parakeet alone 464 ms, whisper.cpp base.en 578 ms and 6.9%,
Nemotron 3.5 streaming 286 ms and 10.2%, Kroko 11.6%, Parakeet streaming 2.4% but 4.5 s.
Moonshine partials beside a Parakeet final won at 309 ms. Two threads beat 4 and 8 on this
shared machine. Parakeet hotwords (`--hotwords`) add 2 names in 70 and about 90 ms a final.

## Reach it from the phone

On bob the ear runs as a user service and sits under T3's HTTPS name at
`wss://bob.tail3b824a.ts.net/ear`: steps 2, 3 and 11 of [GO-LIVE.md](GO-LIVE.md). Tailscale Serve
strips the `/ear` prefix before proxying (`ipn/ipnlocal/serve.go` at v1.104.6), and the ear
answers on any path anyway, the recorder's `record` and `corpus` routes included.
