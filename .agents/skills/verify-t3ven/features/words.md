# Words

The lexicon: the operator's own words, kept with the ear on bob, each with the spellings the
recogniser writes for it. On the phone page, `See words` under Settings opens the Words page:
a count line (`8 words you use, 1 name of your projects and people.`), then each word, the
evidence that the operator says it (`You wrote it in 4 messages`, `Your project`, `From a branch
name`), how it is heard (`Heard right in your voice
3 of 3`, `Heard as "..." in your voice`, or `Guessed from synthetic voices`), the spellings it
`Listens for`, and Pin and Remove; a count of words still only guessed links to the recorder's
`Your words` round; words the voice gets right wait under `Heard right in your voice`; an Add form
takes a word with its `Sounds like` spellings; removed words wait under Removed with Restore. On
the glasses nothing new shows: a lexicon word the recogniser gets wrong comes out right on the
voice page.

## Sub-features

- `words-list`: the words, best first, pinned ones first, each with `Heard as` its aliases.
- `words-add`: a word with sounds-like spellings joins the top of the list at once.
- `words-pin`, `words-remove`: a pin keeps a word whatever the limits; a removal outlives rebuilds.
- `words-take`: the ear merges the lexicon into every take's hints, so an alias snaps to its word.
- `words-voice`: a recording teaches the lexicon as it lands; a word heard right gives up its slot
  unless pinned, a word heard wrong takes what the voice wrote as its alias; the page says which.
- `words-evidence`: a word only a branch, a dependency or a machine names gets no slot and no
  round sentence; the operator's words rank above names.
- `words-round`: the recorder's `Your words` round, made of the words the operator wrote, then
  names, in the operator's own sentences where they wrote one, and its end in counts.
- `words-round-done`: with no word left to hear, the recorder says so in one line and offers no round.

## How to get to it (user POV)

- Phone page, Settings, `Words`, `See words`. `Back` returns to the phone page.
- `Record your words` on the Words page, or `Your words` on the recorder.
- On the glasses: talk to a thread and say a lexicon word.

## Driving it with verify.ts

Run `bun scripts/verify.ts run words`.

Preconditions:

- Fake scenario `working`: `infra: rotate staging certs`, a long run.
- The ear and the mic feeder (`ear: true`). The ear knows `ear/fixtures/demo-lexicon.json`, an
  invented lexicon, copied into `.sim/ear-data/lexicon.json` (`lexicon` in the journey).

- **Find the link.** Phone: Settings shows `Words` with `See words` under the Ear row: shot `01-settings-link`.
- **Open Words.** Phone: tap `See words`. The page lists `Xiomara ... Heard as "CEO Mara"`: shot `02-words`.
- **Add a word.** Phone: `Word` = `Grafana`, `Sounds like` = `graph ana, graffana`: shot
  `03-add-word`. Tap `Add`. The list leads with `Grafana`, `You added it`, `Heard as "graph ana",
  "graffana"`: shot `04-word-added`.
- **Back.** Phone: tap `Back`.
- **Say a lexicon word.** Glasses: base card `click`, `Working`, `rotate staging certs`,
  `long_press`, and the journey plays `ear/fixtures/xiomara-staging-certs.wav`, which the
  recogniser alone writes `Ask CEO Mara to check the staging certs.` The voice page reads
  `Ask Xiomara to check the staging certs.` over `Tap sends.`: shot `05-lexicon-word`.
- **Send.** `click`. The server logs `message.dispatch on rotate staging certs: "Ask Xiomara`.

Run `bun scripts/verify.ts run words-round` for what the voice teaches, on pocket.

Preconditions:

- Pocket with `--ear --lexicon ear/fixtures/demo-lexicon.json`: an ear started fresh with the
  invented lexicon, in `.pocket/ear-data`, and the operator's invented sentences beside it
  (`demo-lexicon-sentences.json`, copied as `lexicon-sentences.json`). In the lexicon,
  `Turborepo` is a project name only and `Kysely` a dependency only. Chromium's fake mic plays
  `ear/fixtures/siobhan-tailnet.wav` (a Piper voice), which the recogniser alone writes
  `Ask Siobhan to review it, then look at Tailnut again.` through the browser.

- **Your words.** The recorder opens on `?round=words`; the journey keeps the ear's secret in the
  page and reloads it. `Sentence 1 of 6. Your own words.` over `Ask Siobhan to review it, then
  look at tailnet again.`, a template, since neither word has a sentence of the operator's: shot
  `01-your-words`.
- **Record.** `Tap to record`, 4.5 s, `Tap when done`: `Saved sentence 1 (x.x s).`
- **The operator's own sentences.** `Sentence 2 of 6` is `Can you move the auth tables over to
  Supabase before Friday?`: shot `02-own-sentence`. `Skip`: `Ask Xiomara whether the Ollama box
  can take the night shift.` (one sentence, two words). `Skip`: `Run kubectl against staging first
  and tell me what breaks.` `Kysely` is in no sentence.
- **End of the round.** `Skip` three more times: `Round done: 6 sentences of your words.`, `1 word
  confirmed fine in your voice.`, `1 real mishearing learned.`, `7 words are still only guessed
  from synthetic voices.`: shot `03-round-summary`.
- **Proof.** The ear's `GET /lexicon`: Siobhan heard right 1 of 1; tailnet heard as `Tailnut` 1 of 1.
- **Words page.** The same tab opens pocket's phone page, `Settings`, `See words`: Siobhan `Heard
  right in your voice 1 of 1` (pinned, so it keeps its slot), tailnet `Heard as "Tailnut" in your
  voice 1 of 1` and `Listens for "Tailnut"`, `Turborepo` with `Your project`, no `Kysely`, the
  rest `Guessed from synthetic voices`, the count line `8 words you use, 1 name of your projects
  and people.`, and `7 words are still only guessed from synthetic voices. Record your words`:
  shot `04-words-learned`.

Run `bun scripts/verify.ts run words-round-done` for the empty round, on pocket, with
`ear/fixtures/demo-lexicon-done.json`: two of the operator's words, both heard right in their
voice, and a branch word. The recorder reads `Nothing left to record: your voice has got every
one of your words right.` and shows no record button: shot `01-round-empty`.

## Gotchas

- The ear reads the lexicon file again whenever it changes, so a journey can seed it while an
  ear from an earlier journey still runs.
- The phone's edits go to `.sim/ear-data/lexicon-edits.json`, which each ear journey clears.
- The real lexicon is built on bob by `scripts/lexicon.ts` from the operator's own words, and
  its sentences file holds the operator's real sentences. Never screenshot either, nor a real
  round: shots use the invented ones.
- The recogniser writes the fixture differently from the file than through Chromium's mic
  ("Tail Net" against "Tailnut"), so `words-round` checks the Words page for whatever spelling the
  ear learned.
- The fixture is one sentence of the round. If the templates in `ear/round.ts` or the demo
  lexicon change its first sentence, the journey fails on it: make a new fixture with `ear/say.ts`.
