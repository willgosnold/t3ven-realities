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

Open `https://bob.tail3b824a.ts.net/ear/record` in Chrome on the phone. Over the tailnet it reads
`Connected over your tailnet as <your login>` and asks for nothing; elsewhere paste the ear's
secret once (`~/.cache/t3ven-ear/secret` on bob). Read the 40 sentences in
`src/labs/ear/sentences.ts`: tap, read, tap. About three minutes. Each recording goes to
`~/.local/share/t3ven-ear/corpus` on bob, owner-only, and never into git or a log. From then on
`bun scripts/ear-bench.ts` scores your voice instead of the public stand-in, with the session
vocabulary as hints; add `--engine parakeet-unified` to compare the runner-up.

Then tap **Your words**, or follow `Record your words` on the Words page: 30 sentences the ear
makes from your own lexicon, the words still only guessed first. Each recording teaches the
lexicon as it lands (Lexicon, Your own voice), and the round ends with what it bought: words
confirmed fine, mishearings learned, words still guessed. Another round takes the next words.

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

The names in the operator's wake phrases (`docs/WAKE.md`) go into every take's hints too, so
"Hey Jarvis" is spelled right once it is a phrase.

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

## Correction timing

A revision that misses the 1.5 s cutoff is dropped, so how often it arrives in time is the number
the cutoff, the model and the effort are chosen on. The ear counts it (`ear/corrections.ts`).

**What is measured.** Every correction the ear asks for while a model is on: the minute, who
asked (`real`, the operator's take; `practice`, a replayed take, the start message's `practice`
flag; `probe`, below), the model and effort, how long from asking to the answer, late answers
included, and the outcome: `fixed` or `unchanged` (in time, with new or the same text), `late`,
or `failed` (an error, a reply that broke the contract, or nothing in 30 s). Counts and times
only, never a word of the text.

**Where it is kept.** `~/.local/share/t3ven-ear/correction-timing/` (mode 0700), one file per
writer so neither waits on the other: `ear.json` from the ear, `probe.json` from the probe, each
mode 0600. Minutes are kept for a day, then folded into hours, which are kept for 31 days; a
month at the probe's rate is about 2,300 corrections in under 200 KB. Times are kept as 50 ms
bins, so a median reads as its bin's middle.

**The probe.** The operator has no glasses yet and few real takes, so `t3ven-correction-probe.timer`
runs `ear/correction-probe.ts` hourly, up to 20 minutes late at random: three public sentences from
`src/labs/ear/sentences.ts` (as Piper is told to say them, lower case and spelled out) with their
session, through `claudeReviser` on the model and effort in the ear's settings, each a minute after
the waiting process was started. It calls the reviser directly, so it works without the ear,
teaches the lexicon nothing and needs no deploy of the ear. A day of it is 72 corrections and 168
model calls (each hour primes four processes and asks three questions), about 190,000 input
tokens, nearly all of them the cached prompt (an ask is about 1,700, a prime about 670), and about
2,000 output tokens. Off in the settings stops it.

**How to read it.**

- `GET .../v1/corrections` (the operator over the tailnet, or the secret) answers the last hour,
  day and week per source and for `all`: `asked`, `inTime`, `unchanged`, `late`, `failed`,
  `p50Ms`, `p90Ms`; and `byHour`, the last week by hour of day on bob's clock.
- The phone page, under Voice correction: `In time 67 of 72 in the last day, 3 of them yours.
  Typical 1.1 s, slow ones 1.3 s.` "Typical" is the median, "slow ones" the 90th percentile.
  When fewer than 8 in 10 of at least five arrived in time, a red line says what to change:
  low effort, Haiku, or that Haiku at low effort is already the fastest pick.
- `bun scripts/correction-report.ts [--days 7]` on bob prints the same counts by day, source and
  model, and by hour of day, with the share of all asked that arrived within 1.5, 2.0, 2.5 and
  3.0 s. A failure never arrives, so it counts against every limit. The share at a limit is what
  the cutoff would keep if it were that limit, which is the number to move it on.

### Where a correction's time goes

Measured 2026-12-09 from 09:43 to 11:13 on bob (load under 1), samples in
`docs/shots/correction-watch/timing-2026-12-09.jsonl`, with
`bun scripts/correction-timing.ts run --minutes 75` and its `summary`: four kinds of sample,
started in turn every 30 s, 37 or 38 each, public sentences with their session, no failures.
Milliseconds, p50 / p90 / range:

| Kind | Spawn to primed | Question to first text | Question to answer | Under 1.5 s |
|---|---|---|---|---|
| The ear's command, Haiku low, asked 10 s after priming | 1254 / 1429 / 1119-1566 | 823 / 910 / 725-1259 | 982 / 1065 / 878-1416 | 38 of 38 |
| The same, no `--effort` | 1290 / 1474 / 1128-1613 | 843 / 1019 / 731-1824 | 994 / 1162 / 910-2048 | 36 of 38 |
| One streamed request to the same endpoint, no CLI | - | 882 / 1778 / 724-2071 | 1056 / 1825 / 902-2121 | 31 of 37 |
| The ear's command, asked 15 minutes after priming | 1207 / 1391 / 1128-1736 | 933 / 1197 / 802-1432 | 1097 / 1362 / 989-1584 | 35 of 37 |

- The process is warm when a take ends. It prints within 190 ms of spawn and is primed by 1.25 s,
  and it is spawned when the take before ends, so only two takes within about a second of each
  other wait for it. One practice take through the live ear, whose waiting process had sat idle
  9 h 16 min, was revised 1019 ms after its final (one sample).
- The time is the first token. About 820 of the 980 ms pass before the first text; the rest of the
  answer takes about 150 ms, and the CLI adds about 22 ms to its own API time. The CLI on bob
  reaches the model through the `ANTHROPIC_BASE_URL` its login shell sets, a proxy on another
  machine on the tailnet (42 ms away), so the first token's time is the proxy's and Anthropic's
  together; with no key of its own, this service cannot split them.
- The effort flag makes no measurable difference (rank-sum z = 1.4 on the answer). The request
  without the CLI is not faster: its tail is worse (z = 3.8), limiter not found.
- A process idle 15 minutes answers about 115 ms later at the median and 300 ms later at p90
  (z = 5.7), and 2 of 37 were late. The other samples ran beside it and shared the prompt cache,
  so a real take after a quiet spell may do worse. Replacing the waiting process every few
  minutes would hide it, at one primed call (about 670 tokens) each time; not done, since it costs
  calls around the clock for about 0.1 s and the late corrections the operator timed took 1.4 to
  2.6 s.
- None of this reproduces those times: in this window the shipped path kept 38 of 38. The probe
  runs all day so that a slow hour shows by hour of day in the report.

## Lexicon

The session's vocabulary forgets everything when the session ends, holds no lowercase term of
art and no person the operator has not just mentioned, and knows nothing of how a word comes
out wrong. The lexicon is the operator's own words, kept on bob beside the ear, each with the
spellings the recogniser writes for it.

### How it is built

`scripts/lexicon.ts` (nightly on `t3ven-lexicon.timer`, or by hand) reads, never writes, the
operator's world: their own messages in every T3 thread, archived and settled included, with T3's
read-only session; commit authors in the git history of every T3 project; pull request authors
from `gh`, both only in repositories the operator commits to; project, repository, dependency,
host, service and branch names; T3 Code's custom words; and the pairs the ear's correction pass
changed (`corrections.jsonl`, a pair per change, never the sentence). A word from messages
counts once it comes up in two of them. Only some of these sources are evidence that the
operator says a word (Evidence, below).

A candidate is a word a general recogniser may not know (`isCandidate` in `ear/mine.ts`): a
code-shaped token, an acronym, or a word outside the 20,000 most frequent of spoken English
(OpenSubtitles 2018), after its inflections and contractions fold back to a stem. Each candidate,
most said first, is spoken by the five Piper voices of the names corpus, each in a different
carrier sentence ("can you check ___ for me today"), and the final model decodes it with no
hints (`ear/probe.ts`). Heard right every time, the same words whatever the case: no slot.
Heard wrong: a slot, and what the recogniser wrote becomes an alias ("CEO Mara" for Xiomara).
An alias must not be everyday speech: never one plain word, never a phrase that starts or ends on
one of the 100 commonest words ("to bounce" for debounce), and a phrase of only common words
must come back twice. Answers are cached by what was said, so a rebuild probes only new words.

Entries rank by real corrections first, then how badly they are heard times how often (log) and
how lately (half-life 180 days) the operator says them; at most 300 are kept, in
`lexicon.json` beside the ear's data, mode 0600. The operator's pins, removals and additions live
in `lexicon-edits.json`, which only the Words page writes, through the ear; they apply when the
lexicon is read, so a removed word stays removed. The ear reads both again whenever they change.

At each take the ear merges (`forTake` in `src/voice/lexicon.ts`): the operator's own words
first, then the session's, then the lexicon's, with the session taking at most half of what is
left while the lexicon has words. The hints snap an alias only when it comes back exactly. The
correction pass is told the session's words, and only the lexicon words that sound close to the
take, as terms; the aliases only snap its reply again. `GET .../lexicon` with the ear's secret hands the entries to any client,
and `forTake(session, entries, T3_LIMITS)` makes T3 Code's custom words of them: 100 terms of 50
characters, 8 aliases each, every spelling unique.

T3 Code's project custom words are read with `server.getSettings` (read scope) and always kept.
The operator's personal custom words are client settings stored on the device that runs T3's
web app, so no server read reaches them; the Words page's Add is the way in for those.

### Rules, written before the runs

1. **Names corpus.** The 200 clips, 170 names. Session vocabulary alone against session plus a
   lexicon mined from that corpus's own world (`--world names`: the session's names, branches
   and lines). Report names right, before and after the correction, WER, and false snaps: a
   hint word in a final that its reference does not have. A lexicon that adds a false snap here
   or on the 158 real-speech clips is worse than none, and does not ship as the ear's default.
2. **Held out.** 66 words in `src/labs/ear/heldout.ts` that no session holds: invented first
   names, lowercase jargon, tools, acronyms, one sentence each, in the five probe voices and in
   two voices the probe never uses. Session vocabulary alone against session plus the held-out
   lexicon. This is the number the lexicon is for. It counts only if it adds no false snap.
3. **Candidates.** The rule (`isCandidate` in `ear/mine.ts`): a code-shaped token, an acronym,
   or a word outside the 10,000 most frequent of spoken English. It holds if it flags at most 2%
   of the word tokens in the real-speech references (plain English) and at least 80% of the
   held-out words. Words a probe hears right get no slot whatever the rule says.
4. **Correction.** On the names corpus finals: the correction pass told the session's words
   alone, against told them with their aliases and the lexicon's words that sound close to the
   take. The lexicon goes to the model only if no more clips get worse, no name is lost, and the
   median correction is no more than 100 ms slower.
5. **The operator's history.** Counts only: candidates per source, how many the recogniser
   hears right every time, how many earned a slot, how many have aliases, how long a cold and a
   warm rebuild take and what processor they use. Never a word.
6. **Cost of a take.** Snapping a 25-word final with the session's 102 hints, against with 100
   lexicon entries more; and the merge at the start of a take.

### Results

**Names corpus** (200 clips, 170 names, five voices), the lexicon mined from the corpus's own
session: 85 candidates, 11 heard right every time, 74 slots, 68 with aliases.

| Hints | Names right | WER | False snaps |
|---|---|---|---|
| Session vocabulary | 140 of 170 | 11.2% | 9 |
| Session and lexicon | **146** | **10.6%** | **6** |
| Session vocabulary, then the correction | 164 | 6.2% | 11 |
| Session and lexicon, then the correction | **166** | **6.0%** | 11 |

The six names come from aliases ("Croco Streaming" for `Kroko streaming`, "T3 Ven realities"),
and three false snaps go: "your client.ts" is now an alias of `earClient.ts` instead of a snap
to `client.ts`. The six left are today's: "silence to" becomes `silenceMs` in four voices. The
corpus was synthesized again for this round (Piper through Python, two threads a voice), so the
session row reads 11.2% where the table above says 10.6%; names are unchanged at 140.

**Held out** (66 words no session holds, one sentence each): the lexicon mined from the words
alone gave 64 candidates (`Caddy` and `Sentry` are common English), 5 heard right every time,
59 slots, 58 with aliases.

| Voices | Hints | Words right | WER | False snaps |
|---|---|---|---|---|
| The five probe voices, 330 clips | Session vocabulary | 149 of 330 | 17.2% | 0 |
| | Session and lexicon | **218** | **11.7%** | 0 |
| Two voices no probe used, 132 clips | Session vocabulary | 64 of 132 | 16.5% | 0 |
| | Session and lexicon | **92** | **10.6%** | 0 |

On the 158 real-speech clips the names lexicon and the held-out lexicon each changed no word
and snapped nothing: WER 21.4% with and without, 0 false snaps. So did the operator's real
lexicon, 196 entries (200 words with the session's): 21.4%, 0 false snaps. A false snap counts a
term written as a whole word where the reference has none; a first count, by letters run
together, also counted two words the recogniser wrote itself that spell a short project name.
That count found a real hole too: a short hint could match across everyday words run together,
so now a word under six letters spans no more words than it has parts (`ear/hints.ts`).

**The candidate rule.** At 10,000, as written, it flagged 3.0% of the plain-English tokens
(contractions and inflections the list keeps apart: "don't", "tackled"), so it failed its 2%.
Folding contractions and suffixes to a stem and moving the line to 20,000 flags 0.9% (7 of 808:
names such as Fiji, Netflix, Valorant, and "caveat") and finds 64 of the 66 held-out words; 30,000
loses six tools. Rerun with `COMMON=<n> bun scripts/lexicon.ts --rule`.

**Aliases.** The first rule took every misspelling the probe wrote: held out 233 of 330, but
aliases such as "to bounce" (debounce), "red is" (Redis) and "tail it" (tailnet), phrases
anyone says. Refusing any phrase that starts or ends on a top-100 word cost real ones ("your
client.ts", 3 names on the corpus). The rule that ships refuses only phrases made of everyday
words that start or end on a little one, and asks the rest of them to come back twice: 218, with
"CEO Mara" and "your client.ts" kept and "to bounce" gone.

**Correction.** Haiku 5.5 at low effort on the names corpus, one run each:

| Finals | The model is told | Names shown | Clips better, worse | False snaps | Took, p50 / p90 |
|---|---|---|---|---|---|
| Session hints | The session's words (today) | 164 of 170 | 54, 1 | 10 | 992 / 1079 ms |
| Session and lexicon | The session's words | 165 | 51, 1 | 8 | 994 / 1169 ms |
| Session and lexicon | The words with their aliases | 166 | 53, 0 | 11 | 1047 / 1152 ms |
| Session and lexicon | The words, terms only (ships) | 166 | 50, 2 | 11 | 995 / 1098 ms |

The model is not deterministic. The second and fourth rows send it the same finals and, on
this corpus, the same terms, and differ by three false snaps, one name and one clip: that is
the noise of one run. Within it the lexicon helps the correction by a name or two and costs
nothing measurable. Rule 4 passes for the aliases (no clip worse, no name lost, 53 ms slower);
rule 1 cannot tell the rows apart. The model reads terms only: the smaller prompt, and fewer of
the operator's words sent out per take, with no measured loss. The aliases still snap its reply.

**The operator's own voice** (the recorder's 40 sentences, 381 words, 34 mentions of session
names; measured 2026-12-08, read in place, numbers only). This is the day-one check of the
assumption that synthetic voices mishear as the operator does.

| Hints | Names right | WER |
|---|---|---|
| None | 24 of 34 | 15.7% |
| Session vocabulary | 31 | 8.9% |
| Session and the names lexicon | 31 | 8.9% |

Session against none, paired bootstrap over clips: +2 to +13 names and -12.0 to -2.5 WER points
(95%), a real gain. The lexicon against the session changed no final at all: the interval is
zero. The assumption does not hold well:

- The 21 lexicon words come up 22 times. The recogniser alone got 14 of them right in the
  operator's voice, where all five Piper voices got each of them wrong at least once.
- Of the 8 it got wrong, every one had synthetic aliases, and the aliases matched what it wrote
  once. Synthetic mishearings predict the operator's 1 time in 8.
- The other way round holds: the 6 mentions of words the probe heard right every time were
  heard right in the operator's voice too.

So a synthetic miss earns a slot but is weak evidence of how the word goes wrong. Real
corrections already rank first and count as two sightings of an alias; these numbers say they
should, and that the operator's recordings are the better source of aliases. Forty sentences
are small: the 8 misses are the whole sample.

### Your own voice

The day-one check above says the synthetic probe is a poor stand-in for the operator. So the
operator's own recordings now teach the lexicon (`ear/learn.ts`), and outrank the probe.

- **Each recording teaches as it lands.** The ear decodes it with its running engine and no
  hints, and keeps the sentence and what the recogniser wrote in `voice.json` beside the lexicon
  (mode 0600, the ear the only writer). The evidence is worked out from those whenever the
  lexicon is read, against whatever words it holds then, so a word mined tomorrow learns from
  today's recordings without a decode.
- **A mention** is a lexicon word in the sentence whose neighbours came back right; the words
  between them are what the recogniser wrote for it. Where the neighbours came back wrong the
  recording says nothing about the word, unless the word itself came back whole.
- **Real outranks synthetic, both ways.** A word the voice got right every time it was heard gives
  up its slot, though every synthetic voice missed it, unless the operator pinned or added it or
  a real correction holds it. A word the voice got wrong keeps or takes a slot, even one the probe
  heard right (the miner now keeps those as `fine`), and what the voice wrote replaces the
  synthetic aliases, through the same `goodAlias` rule. Such words rank above the guesses.
- **The first recordings count.** On start the ear decodes every recording in its corpus it has
  no transcript of from the running engine, one at a time, and logs how many: once for the 40,
  then none.
- **The "Your words" round.** `GET .../round` builds up to 30 sentences (`ear/round.ts`). Words go
  by rank, the ones no recording has heard first. Since 2026-12-09 it reads only words with
  evidence, in the operator's own sentences where they have one (Evidence, below). Other words
  go two to a template sentence, each in a clause that suits its kind: a person, a file, an
  identifier, a tool. No model writes them. The recorder holds them in memory only;
  recordings land in the corpus as set `words`, and the round's end says what it bought.

Rules, written before the runs (`bun scripts/ear-own-words.ts`, counts only):

7. **Held out on the operator's voice.** The 40 starter recordings, in the order recorded,
   recording i in fold i mod 4. Learn from three folds, score the fourth, rotate. Hints: the
   session vocabulary; session and today's lexicon; session and the lexicon after it learned from
   the three folds. Report names and terms right (a mention of a session name or a lexicon word in
   the reference, spelled right in the final) and WER, pooled and per fold, with the spread across
   folds. If the per-fold differences straddle zero, this cannot show a difference, and the
   report says so.
8. **What the 40 change.** Learning from all 40: how many entries of the deployed lexicon give up
   their slot, how many entries' aliases the voice replaces (aliases dropped, aliases added), and
   how many words have evidence, right and wrong. Counts only.
9. **False snaps.** The 158 real-speech clips with today's lexicon and with the lexicon after the
   40, no session. If false snaps rise, stop: it does not ship.

Results, measured 2026-12-08 on a private copy of the 40 starter recordings and the deployed
lexicon (201 entries), Parakeet, counts only:

| Lexicon | Hints | Names and terms right | WER | False snaps |
|---|---|---|---|---|
| Deployed, 201 entries | Session vocabulary | 50 of 55 | 8.9% | 1 |
| | Session and today's lexicon | 50 | 8.9% | 1 |
| | Session and the lexicon after the voice | 50 | 8.9% | 1 |
| Names corpus's, 74 entries | Session vocabulary | 31 of 34 | 8.9% | 1 |
| | Session and today's lexicon | 31 | 8.9% | 1 |
| | Session and the lexicon after the voice | 31 | 8.9% | 1 |

- **Rule 7 cannot show a difference.** Every held-out final is the same in every fold under all
  three hints: the learned-minus-today difference is 0 names and 0.0 WER points in each of the
  four folds. What limits it: the lexicon changed no final on these sentences even before
  learning, since the session vocabulary already snaps their names, and few words come up in
  more than one of the 40, so an alias learned from three folds seldom meets its word in the
  fourth. The names lexicon, the one these sentences are about, is run as well for that reason.
- **Rule 8, what the 40 change.** In the deployed lexicon, 16 mentions of its words, 15 with both
  neighbours right: 14 words have evidence, 8 heard right every time and 6 heard wrong. **8 of the
  201 entries give up their slot** (193 keep one). **5 entries' aliases are replaced**: 11
  synthetic aliases dropped, 2 real ones added; the other spellings the voice wrote are everyday
  words, which `goodAlias` refuses. A private rebuild of the lexicon has 40 `fine` words; none
  comes up in the 40, so none takes a slot. With the names lexicon: 21 mentions of 20 words, 7
  right every time and 13 wrong; 7 of 74 give up their slot, 13 have their aliases replaced (26
  dropped, 7 added).
- **Rule 9 holds.** On the 158 real-speech clips the deployed lexicon makes 2 false snaps and 21.7%
  WER before learning and the same after; the names lexicon 0 and 21.4% both ways. The 2 are not
  from this change: the lexicon has grown from 196 entries, which made none, to 201.
- **Day one's 14 of 22** counted a word right when its letters ran together, as the bench scores
  names. The lexicon judges a word as the probe does, the same words whatever the case, so "T3
  Ven realities" is not `t3ven-realities`: by that rule the voice got 8 of the names lexicon's
  21 mentions right.
- **Cost.** The ear learned from the 40 on start in 12.5 s at nice 15 (one decode each, 2
  threads); a second start decoded none. Working out the evidence happens once per change to the
  lexicon, its edits or `voice.json`, not per take.

**The operator's history** (measured 2026-12-08, counts only). 114 threads (T3's 569 archived
threads are all this project's demo threads), 151 typed messages, 10 repositories, 720 pull
requests, 9,049 commit authorships, no T3 project words (personal ones are out of reach, above),
no corrections yet (the ear has not run with the lexicon).

| Source | Candidates | Heard right every time | Earned a slot | With aliases |
|---|---|---|---|---|
| Messages | 32 | 4 | 28 | 21 |
| People | 5 | 0 | 5 | 4 |
| Projects | 213 | 43 | 170 | 135 |
| All, a word counted once | 240 | | 196 | 154 |

**Cost.** A cold build probed all 240 in 894 s on the clock and 2,981 s of processor, about 3.3
cores at nice 10 (six minutes of synthesis, nine of decoding; peak 1.3 GB). A rebuild with
nothing new took 12 s, 1.9 s of processor, nearly all of it reading T3. A take pays 0.14 ms to
merge, and snapping a 26-word final with the session's 102 hints and the lexicon's 100 entries
(197 words, 142 aliases) takes 6.9 ms against 3.2 ms with the session alone, at every partial
and the final.

### Evidence

On 2026-12-08 the operator read one "Your words" round of 30 sentences and found that about two
thirds of it was words they never use. They were right about the share. The cause was the
`projects` source. It held branch words, dependency names, hosts and services, and agents write
most of those. 171 of the lexicon's 201 entries came from `projects` alone, and 36 of the 61
words in that round were in no message the operator wrote. Agent messages were not the cause:
the miner already kept only `createdBy: "user"` messages.

A word earns a slot only when there is evidence that the operator says it (`evidenceOf` in
`src/voice/lexicon.ts`). A word a file contains is not evidence.

- **The operator uses it.** They wrote it in a message, added or pinned it, it is one of their
  T3 words, a correction changed a word into it, or their recorded voice got it wrong. That last
  one keeps what the round they read taught.
- **A name.** A T3 project, its repository, or someone in a repository the operator commits to.
  The operator addresses those by name. Names rank below every word the operator uses.
- **No evidence.** A word only a branch, a dependency or a machine names. The miner records which
  kind of fact it came from (`branches`, `dependencies`, `machines`) and puts the word on the
  bench (`fine`). It gets no slot, no probe and no round sentence. It still settles the spelling
  of a word the operator writes. If the operator's voice gets a benched word wrong, the word
  takes a slot.

A `lexicon.json` built before the change still decodes. Its `projects` words read as names until
the next build sorts them.

Two decisions came from counts on bob (2026-12-09):

- **People.** 8 of the 10 repositories have the operator's commits; 2 they only cloned. All 5
  people the miner finds come from the 8. People from a repository the operator never committed
  to are dropped when the miner gathers its sources (179 authorships today, no names among them).
- **Messages T3 marks `creationSource: "server"`.** All 13 come from T3's v1 importer
  (`migration:v1`), which marks every v1 user row as the user's. None carries a schedule, a
  guest, or T3's automation prefix, so they stay. The miner now skips any message T3 marks as a
  scheduled task, a guest, an idle compaction or a legacy schedule. That rule skipped 3 messages,
  all idle compactions. Our gateway sends as `mobile`.

**The round** reads only the words the operator wrote, added or pinned, and then names, that
their voice has not yet got right. A word whose only evidence is a correction or the voice keeps
its slot and is not read again. The voice already taught its mishearing. 67 of the 71 pairs in
`corrections.jsonl` are words from the starter sentences or the names corpus. The live half of
`ear-bench.ts` replays clips through the running ear, so most of that file is likely benchmarks,
not real takes (inferred from the words, since a line does not say where it came from). A word the operator wrote is read in one sentence of theirs that says it
(`ownSentences` in `ear/mine.ts`). The sentence has 6 to 30 words and fewer than 300 characters,
with no code, path, link, address or hash. The newest message wins. The miner keeps one sentence
per word in `lexicon-sentences.json` beside the lexicon (mode 0600). Only the ear's `GET
.../round` serves it. A word without such a sentence gets a template. A round is as long as the
words left, up to 30 sentences. With none left, the recorder says so in one line and offers none.

**Hints.** The benched words are not hints. On the operator's 70 recordings (40 starter, 30 from
the old round), held out four ways, adding them back changes nothing on the words with evidence.
They help only on the 30 sentences that were built from them. Counts are from
`bun scripts/lexicon-evidence.ts --before <copy> --after <rebuilt copy>`, with a rebuild of a
copy of bob's data:

| Hints | Hint words | WER, all 70 | WER, starter 40 | WER, old round 30 | Words with evidence right | Every lexicon word right |
|---|---|---|---|---|---|---|
| None | 0 | 16.2% | 15.8% | 16.6% | 47 of 74 | 79 of 122 |
| Today's lexicon | 181 | 10.0% | 15.0% | 5.1% | 56 | 98 |
| Today's, without `projects`-only words | 23 | 14.6% | 15.8% | 13.5% | 53 | 85 |
| The new rule | 81 | 11.0% | 11.6% | 10.5% | 66 | 99 |
| The new rule, benched words as last hints | 200 | 9.3% | 11.8% | 6.9% | 66 | 103 |

- The decision is between the last two rows. They differ only in the benched words, and the
  words with evidence come out the same, 66 of 74, in each set. So the benched words stay out.
- Removing `projects`-only words from today's lexicon costs 3 words with evidence, because
  `projects` held the project names too.
- Do not read the new rule's gain on the starter set as the rule's doing. Today's lexicon was
  built before `corrections.jsonl` existed, and 67 of its 71 pairs are likely benchmark replays
  of these recordings. The same pairs feed both rows that use the new rule.

**What it changed** on a copy of bob's data:

- **Entries.** 201 became 72: 61 words the operator uses and 11 names. 194 words wait on the
  bench, 183 of them with no evidence.
- **Read by the ear.** With what the 70 recordings taught, the ear reads 80 entries. 22 are words
  the operator wrote and 10 are names. A correction alone holds 25, and the operator's voice alone
  holds 23, mostly branch words it got wrong in the round they read.
- **The next round.** 21 sentences: 18 of the operator's own and 3 templates. 25 words: 22 they
  wrote and 3 project names.
- **Cost.** The rebuild probed 23 new words and took 52 s on the clock and 160 s of processor at
  nice 15 (peak 1.2 GB).

Still unproven: whether the operator's own sentences read aloud better than templates, and
whether a word the operator says but never writes is missing. The Words page's Add is the way
in for those. The corrections file cannot tell a bench from a real take.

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
    bun scripts/ear-corpus.ts --heldout [--other-voices]          # the held-out words
    bun scripts/lexicon.ts --world names|heldout                  # a lexicon from a made-up world
    bun scripts/ear-bench.ts --corpus named --lexicon /tmp/t3ven-lexicon-names/lexicon.json
    bun scripts/lexicon.ts --rule; bun scripts/lexicon.ts --cost <lexicon.json>
    nice bun scripts/ear-own-words.ts [--lexicon f] [--fine f]   # the voice teaching the lexicon, rules 7 to 9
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

## Listening for the name

With `Listen for T-3PO while the display is awake` on, where the mic can stay open, the app
streams the mic to the ear whenever the display is awake and no take runs, in wake mode
(`ear/wake.ts`, `docs/WAKE.md`). **With this on, other people's speech near the operator streams
to bob and is discarded there.** The ear keeps a stretch of speech only if it starts with a wake
phrase. Any other stretch's audio and words are never written to disk, logged, sent to the
correction model or sent back. A test in `ear/ear.test.ts` fails if they reach any of those.
The recorder's corpus never gains a clip from wake mode.

## Reach it from the phone

On bob the ear runs as a user service and sits under T3's HTTPS name at
`wss://bob.tail3b824a.ts.net/ear`: steps 2, 3 and 11 of [GO-LIVE.md](GO-LIVE.md). A socket or a
request from the operator's login through Tailscale Serve needs no secret (`tailnet/trust.ts`);
`GET .../whoami` names the login the ear sees, or answers 401. Anyone else still sends the secret,
and Funnel traffic gets 403. A process on bob can forge the header; bob is the operator's own. Tailscale Serve
strips the `/ear` prefix before proxying (`ipn/ipnlocal/serve.go` at v1.104.6), and the ear
answers on any path anyway, the recorder's `record` and `corpus` routes included.
