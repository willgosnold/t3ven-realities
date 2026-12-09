# Wake phrases

Say its name first, wherever you are dictating, and the words go to T-3PO. "Hey T-3PO, start a
thread to fix the oauth redirect" reaches T-3PO as "start a thread to fix the oauth redirect".
Words with no name at the start go where they were already going.

One pure function decides: `addressOf(text, phrases)` in `src/voice/address.ts`. Every
microphone and text field the app owns or hooks calls it.

## The rule

- An address is the first words of what was said. A name later in the sentence is not one:
  "Tell T-3PO to stop" goes to the thread on screen. "T-3PO's reply was wrong" is about T-3PO,
  not to it.
- Filler and greetings before the name are skipped: um, uh, okay, so, hey, hay, hi, a. A
  greeting alone never addresses.
- The name may be written the way a recogniser writes it: `T-3PO`, `T3PO`, `T three P O`,
  `tee three pee oh`, `T3P0`, with or without "hey" and a comma. It may also be one letter off
  (`T3PAO`, `T3, PFO`, `Jervis` for Jarvis), but only when the name has four letters or more and
  every digit in it came back. "Typo" is never T-3PO.
- A name with nothing after it ("Hey T-3PO.") is a bare address. On the glasses and in pocket it
  opens a take for T-3PO. Through the gateway it sends nothing.

## The phrases are a setting

The default list is `Hey T-3PO` and `T-3PO`. The list lives with the gateway on bob, in
`~/.config/t3ven/wake.json`, so every surface shares one. The phone page's `Wake phrases` section
adds and removes phrases. A phrase must name someone: "Hey" alone is refused, and so is a name
under three letters. Each name is added to the ear's hints at every take, so the recogniser
learns to spell it. The glasses and pocket read the list when they pair and after each edit.
When the gateway cannot be reached they keep the defaults.

## Where it works

| Surface | What happens |
|---|---|
| Glasses and pocket, hold or Mic | The voice page's strip turns to `-> T-3PO` as soon as the words on screen carry the name, from any screen. The phrase leaves the words shown. A tap sends; words to T-3PO never send themselves. |
| Pocket's words field | The same: typed words with an address show `-> T-3PO` on the confirm page. |
| Anything on the tailnet | `POST /t3po/v1/say` on the gateway. No secret over the tailnet. |
| Handy, at the desk | `desk/t3po-hook` as Handy's transcription hook. Addressed words go to T-3PO and paste nothing. |
| Any tool that runs a command | `desk/t3po-hook "Hey T-3PO, what's running?"`, or text on stdin. |

The confirm rule still holds on the glasses: nothing sends that the operator has not seen with
its destination. Moonshine's quick words do not always carry the name (in one journey run they
read `83 p.o.` and `3PO:`). When they miss it, the strip turns at the final, which still comes
before any tap. The gateway's door has no confirm step, so the phone page shows `Sent to T-3PO`
with Undo instead (below).

## The gateway's door

| Call | Does |
|---|---|
| `GET /v1/wake` | `{phrases: string[]}` |
| `PUT /v1/wake {phrases}` | Sets the whole list. `400 {error}` says why a phrase was refused. |
| `POST /v1/say {text}` | Routes dictated text. Answers `{routed: "t3po" \| "none", text, sent}`. With `t3po`, `text` is what was sent. With `none`, nothing is sent and `text` comes back exactly as it came. Takes JSON, or the words as `text/plain`. |
| `POST /v1/t3po/undo` | T-3PO's own Undo (`src/t3po/undo.ts`): stops and archives what its latest run launched, each thread proven T-3PO's by its first message. `{undone: [{threadId, title}]}` |

The gateway logs whether a say was routed, never its words. Unaddressed words are never kept.

## Undo

A misfire now reaches an agent with full access, so the undo that exists is in reach. While
T-3PO's latest run has launched a thread that still works, the phone page's `Wake phrases`
section shows `Sent to T-3PO` with `Started: <title>` and `Undo`. Undo is T-3PO's own: the same
driver as the Undo row on T-3PO's card, with the same proof. Off the phone,
`POST /v1/t3po/undo` does the same.

## Install at the desk

### Handy (verified in its source, v0.10.0 and later)

Handy runs `<app data dir>/hooks/transcription` after each dictation. It writes the transcript to
the hook's stdin and pastes what the hook prints. Empty output pastes nothing. A failure, or more
than 30 s, pastes the original.

    # macOS
    mkdir -p ~/Library/Application\ Support/com.pais.handy/hooks
    cp desk/t3po-hook ~/Library/Application\ Support/com.pais.handy/hooks/transcription
    chmod +x ~/Library/Application\ Support/com.pais.handy/hooks/transcription
    # Linux
    mkdir -p ~/.local/share/com.pais.handy/hooks
    cp desk/t3po-hook ~/.local/share/com.pais.handy/hooks/transcription
    chmod +x ~/.local/share/com.pais.handy/hooks/transcription

The hook needs `curl` and Tailscale up. It waits at most 4 s for the gateway. If the gateway is
down, slow or refuses, the text pastes as it came, so nothing is lost. `T3PO_GATEWAY` overrides
the address and `T3PO_SECRET` sends the gateway's secret when off the tailnet. Handy started from
the Dock has no shell PATH, so the hook looks for curl itself. Windows is unverified: Handy's
README covers macOS and Linux only.

Every transcript goes to bob, addressed or not, since the router lives there. bob is the
operator's own machine on the tailnet, and the gateway keeps none of it.

### Any other tool

    desk/t3po-hook "Hey T-3PO, what's running?"     # prints nothing; T-3PO has the words
    echo "Dear Sam, ..." | desk/t3po-hook            # prints the text back

### OpenWhispr: no hook

OpenWhispr detected "Hey <agent name>" in dictation and sent the rest to its assistant. It
retired that feature on the phone on 2026-10-19 (PR #2792) and on the desktop on 2026-12-07
(v1.12.5, PR #3615), "so ordinary dictation never triggers an assistant reply by accident". Its
detector took the name at the start, after a greeting, or at the start of any sentence, and
matched names over four letters fuzzily, one or two edits. It has no webhook or script hook.
Its assistant can still call a custom OpenAI-compatible endpoint, but only from the Voice
Assistant hotkey, not from a spoken name. Nothing ships for it.

### Wispr Flow: no hook

Wispr Flow sends text only to the focused app. Its help center lists no webhook, script, URL
scheme or other destination. Its developer API is speech-to-text for your own app, and its MCP
server reads notes and meetings, "not dictations". Nothing ships for it.

### The tweet

Not found on X, in OpenWhispr's issues, or in T3 Code's discussions. The likely setup, inferred:
the OpenWhispr iOS keyboard between 2026-09-25 and 2026-10-19, the only window when phone wake
words and custom endpoints both existed. The agent was named "Jarvis", and a custom endpoint
pointed at a proxy that forwarded the instruction to the coordinator thread. That path no longer
exists in OpenWhispr.

## Measured

`bun scripts/wake-measure.ts --t3`, 2026-12-08. The output is in
[`shots/wake/measure.md`](shots/wake/measure.md). For the names corpus (200 clips, five Piper voices), every other
clip got a wake phrase in front, said by the clip's own voice and alternating `Hey T-3PO` and
`T-3PO`. The ear's engine decoded each clip with the session's hints, as the ear does. For the
operator's 40 recordings, text only, each decode was routed as it was, then with each written
form of a phrase from the voices in front. Only counts come back for the operator.

| Set | Addressed, caught | Words after the name kept | Unaddressed, taken as addressed |
|---|---|---|---|
| Names corpus | 97 of 100 | 88 of 97 | **0 of 200** |
| Operator's recordings, 9 written forms each | 320 of 360 | 320 of 320 | **0 of 40** |
| Names corpus, exact spellings only (same decodes) | 83 of 100 | | 0 of 200 |
| Operator's recordings, exact spellings only | 160 of 360 | | 0 of 40 |

- The one-letter rule raised the catch from 83 to 97 of 100 on the same audio, with no false
  address. The operator's 40 lines include two that say T-3PO mid-sentence ("Tell T-3PO to...",
  "Ask T-3PO what...") and one that says "Tell Jarvis to...". None was taken.
- Piper never says a line the same way twice, so each run hears different audio. Three runs
  caught 69, 89 and 97 of 100, with the router changing between them. The compare rows run two
  routers on one run's decodes, so they measure the router alone.
- Misses come from one name-mangling voice ("Haiti 3PO" for "Hey T-3PO") and from "Hei", which
  the lead words do not include. Adding it after seeing it would fit the test, so it is left out.
- The 9 lost first words are recognisers splitting the name oddly ("T3 P-O-O"), which leaves a
  stray letter in front of the words.
- These are synthetic voices. The operator's clips carry no spoken wake phrase. Only their
  recordings of one will say how often the operator's own "Hey T-3PO" is heard.

How the recognisers write the phrases (five Piper voices). The ear's final routed 9 of 10.
Moonshine's quick words routed 7 of 10. T3 Code's speech (`src/t3/speech.ts`), with a sentence
after the phrase, routed 8 of 10: it wrote `Hey T3POO` and `Hey to 33, P, O` for the two it
missed. Full table in the shots file.

## Thread addressing: measured, not shipped

The same shape could name a thread: "refactor billing thread, skip the migration". It would skip
T-3PO's relay turn of five seconds or more. The lab matcher is in `scripts/wake-measure.ts`, not
in the app. It accepts a thread's full title, or a run of its words followed by "thread", at the
start, and only when exactly one thread matches.

| Set | Named a thread: right, wrong, missed | Unaddressed, taken for a thread |
|---|---|---|
| Names corpus, 50 clips with a title in front | 31, 0, 19 | 0 of 200 |
| Operator's recordings | - | 0 of 40 |

It never picked a wrong thread here, and the confirm page would name the target, so it met the
bar. It still does not ship:

- The test session has seven distinct titles. The operator's server holds over a hundred threads,
  many with near titles. How often those collide was not measured, and a collision is the
  failure that sends words to the wrong agent.
- The door has no confirm step, so thread addressing could never go through it.
- It missed 19 of 50. Those fall through to the screen's own destination, which works but
  surprises the speaker.
- T-3PO already relays "tell the billing thread to skip the migration" from any screen now. That
  costs one T-3PO turn, and the operator gets the relay without a new way to misroute.

Measuring it against the real titles (counts only) is the next step, if it is wanted.

## The open ear: no hold

Where the mic can stay open, the awake display listens with no hold. Say "Hey T-3PO, what's
running?" from any screen and a take for T-3PO opens. Anything that does not start with the name
is thrown away in the ear.

- **It follows the display.** While the HUD is awake, a peek included, no take runs, and the
  screen is not the pair screen or the first-day check, the mic streams to the ear in wake mode.
  Rest closes it. A hold works as before, and takes the mic over while it runs.
- **It says so.** The strip ends with `●` while the mic is open for the name, or with the word
  `mic` where the glyphs answer has not yet said the font draws the dot.
- **The ear spots, with what it already has** (`ear/wake.ts`). Silero splits the audio into
  stretches of speech. Moonshine reads each stretch's first words every 300 ms. If they never
  name T-3PO, Parakeet reads the stretch's first 3 s once, since Moonshine writes "Hey T-3PO" as
  `83 p.o.` in some voices and Parakeet writes it right. Then the router decides. No new model.
- **A stretch that starts with the name becomes the take.** The ear sends `woke` and goes on with
  the same socket, holding the audio from 800 ms before the first word. The driver hands that
  socket and the open mic to the take the HUD opens. Nothing said after the name is lost to a
  reconnect. The voice page shows `-> T-3PO` with the phrase taken off. The take ends on a tap or
  on silence and waits for a tap to send, as words to T-3PO always do. There is no hands-free send.
- **Where it works is a hardware answer and a setting.** `openMic`, the seventh answer in
  `Profile.hardware`, is false on the G2 and true in pocket. The first-day check's Mic step holds
  the mic open for a minute while the operator talks and counts the audio that arrives: 540 of 600
  frames or more is yes. Beside it, the phone setting `Listen for T-3PO while the display is
  awake` is on by default, and takes effect only where the answer is yes and an ear is set up. In
  pocket that means on today, with the phone's own mic. `docs/ASSUMPTIONS.md` has rows for the
  open mic, for audio continuing while the display is awake, and for the battery.
- **It always uses the ear, whatever engine writes finals.** T3 Code's speech serves one take at
  a time and shows first words in about 2 s, so it cannot spot. With T3's speech chosen, a woken
  take still runs on the ear.

### Privacy, as hard lines

With this on, other people's speech near the operator streams to bob and is discarded there. Audio
and words from a stretch that does not start with a phrase are never written to disk, never
logged, never sent to the correction model and never leave the ear: the ear sends nothing at all
until it wakes. `ear/ear.test.ts` fails if a discarded stretch reaches the client, a log line, the
reviser or the corpus folder. The recorder's corpus never gains a clip from wake mode. A woken
take skips the correction pass, as every take for T-3PO does.

### Measured

`scripts/open-ear-measure.ts`, 2026-12-08. The output is in
[`shots/open-ear-measure/measure.md`](shots/open-ear-measure/measure.md). The spotter ran as the ear runs it,
with the ear's own engine, on a virtual clock: 100 ms frames, each decode timed for real. Each
clip was played as it is, then with a wake phrase in front, said by a Piper voice. Counts only
for the operator.

| Set | False wakes, played as is | Caught, a phrase in front | Take cut words after the name | First word after the name heard differently | Delay from the end of the name to the take: median, p90 |
|---|---|---|---|---|---|
| Public real speech, 158 clips | **0 of 158** | 114 of 158 | 0 of 114 | 27 of 114 | 0.06 s, 0.36 s |
| Operator's 40 recordings | **0 of 40** | 29 of 40 | 0 of 29 | 0 of 29 | 0.05 s, 0.37 s |

- **False wakes are zero on both sets.** Speech that did not start with the name never opened a take.
- **No take cut a word.** Every woken take held all of the speech after the name, since it keeps
  the stretch's audio from before its first word. The 27 public clips whose first word came back
  differently are the recogniser hearing a spliced, often noisy clip differently, not lost audio.
- **About 7 in 10 phrases woke** on these runs: 114 of 158 and 29 of 40 here, 127 and 32 in a
  first run. Piper says the phrase differently each run. A miss is a phrase that neither
  Moonshine's quick words nor Parakeet's one careful read wrote in a form the router knows. It
  sends nothing, and the operator can hold to talk.
- **Delay** is measured from where the name's speech ends in its clip, by loudness, to the
  decision. It is mostly one quick decode. The careful read, about 3 s into the stretch, is the
  tail.
- **Cost on bob**, one process at 2 threads: 16 CPU seconds per hour of silence (0.4% of one
  core), and 1,458 CPU seconds per hour of ordinary talk with no name in it (40.5% of one core,
  while the talk lasts). Talk costs Moonshine reads every 300 ms over each stretch's first 3 s,
  plus one Parakeet read of those 3 s. Silence costs only Silero.

**After other speech.** `scripts/open-ear-measure.ts --after 3,6 --quiet 3`, 2026-12-09, the public
clips only, two runs. Each phrase and clip played again through one spotter, a few seconds after
the set's previous clip, as when the name follows someone else's words. Columns from one run share
its Piper phrases.

| Run | Cold, as above | After 3 s of quiet | 3 s after other speech | 6 s after other speech |
|---|---|---|---|---|
| 1 | 120 of 158 (75.9%) | not run | 108 (68.4%) | 113 (71.5%) |
| 2 | 122 of 158 (77.2%) | 117 (74.1%) | 119 (75.3%) | 118 (74.7%) |

- **Other speech first costs little or nothing we can measure.** 68 to 75% woke after it, against
  76 to 77% cold in the same runs. The same column moves by up to 11 clips from one run to the
  next, as much as the gap, and in run 2 quiet alone cost as much as speech. No take opened on the
  speech before the name.
- Run 2 shared bob with other work, so only its catch counts are given. The ear is the same code
  before and after the mic fix (`docs/labs/mic-toggle.md`), so these rates hold for both.

### Limits

- The name must start a stretch: after about 2 s of quiet, as the ear's detector splits speech.
  Said mid-conversation after a short pause, it is inside a stretch already dropped.
- The simulator passes on about 70% of real-time audio while the mic is open (414 of 600 frames
  in a minute of speech), so its first-day check answers no. Real glasses are unmeasured.
- In the simulator, a mic turned back on within about 100 ms of an off leaves the old capture
  running, and the ear hears two streams interleaved: the name is missed while the strip shows
  the mic's mark. The app waits 300 ms between them (`MIC_SETTLE_MS`). Whether the glasses need it is unproven.
- Unproven after other speech: a gap under 3 s (the detector needs 2 s of quiet to end the stretch
  before, so sooner is expected to miss); a room's noise between the stretches, where the clips
  here have digital silence; and the operator's own voice, which these runs did not play.
