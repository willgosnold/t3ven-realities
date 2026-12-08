# Words

The lexicon: the operator's own words, kept with the ear on bob, each with the spellings the
recogniser writes for it. On the phone page, `See words` under Settings opens the Words page:
each word, where it came from, how often it is said, how it is heard (`Heard right in your voice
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
- `words-round`: the recorder's `Your words` round, made of the lexicon's words, and its end in counts.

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
  `03-add-word`. Tap `Add`. The list leads with `Grafana`, `From you`, `Heard as "graph ana",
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
  invented lexicon, in `.pocket/ear-data`. Chromium's fake mic plays
  `ear/fixtures/siobhan-tailnet.wav` (a Piper voice), which the recogniser alone writes
  `Ask Siobhan to review it, then look at Tailnut again.` through the browser.

- **Your words.** The recorder opens on `?round=words`; the journey keeps the ear's secret in the
  page and reloads it. `Sentence 1 of 5. Your own words.` over `Ask Siobhan to review it, then
  look at tailnet again.`: shot `01-your-words`.
- **Record.** `Tap to record`, 4.5 s, `Tap when done`: `Saved sentence 1 (x.x s).`
- **End of the round.** `Skip` four times: `Round done: 5 sentences of your words.`, `1 word
  confirmed fine in your voice.`, `1 real mishearing learned.`, `8 words are still only guessed
  from synthetic voices.`: shot `02-round-summary`.
- **Proof.** The ear's `GET /lexicon`: Siobhan heard right 1 of 1; tailnet heard as `Tailnut` 1 of 1.
- **Words page.** The same tab opens pocket's phone page, `Settings`, `See words`: Siobhan `Heard
  right in your voice 1 of 1` (pinned, so it keeps its slot), tailnet `Heard as "Tailnut" in your
  voice 1 of 1` and `Listens for "Tailnut"`, the rest `Guessed from synthetic voices`, and
  `8 words are still only guessed from synthetic voices. Record your words`: shot `03-words-learned`.

## Gotchas

- The ear reads the lexicon file again whenever it changes, so a journey can seed it while an
  ear from an earlier journey still runs.
- The phone's edits go to `.sim/ear-data/lexicon-edits.json`, which each ear journey clears.
- The real lexicon is built on bob by `scripts/lexicon.ts` from the operator's own words. Never
  screenshot it, nor a real round: shots use the invented one.
- The recogniser writes the fixture differently from the file than through Chromium's mic
  ("Tail Net" against "Tailnut"), so `words-round` checks the Words page for whatever spelling the
  ear learned.
- The fixture is one sentence of the round. If the templates in `ear/round.ts` or the demo
  lexicon change its first sentence, the journey fails on it: make a new fixture with `ear/say.ts`.
