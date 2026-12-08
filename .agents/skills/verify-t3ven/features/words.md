# Words

The lexicon: the operator's own words, kept with the ear on bob, each with the spellings the
recogniser writes for it. On the phone page, `See words` under Settings opens the Words page:
each word, where it came from, how often it is said, how it is misheard, and Pin and Remove; an
Add form takes a word with its `Sounds like` spellings; removed words wait under Removed with
Restore. On the glasses nothing new shows: a lexicon word the recogniser gets wrong comes out
right on the voice page.

## Sub-features

- `words-list`: the words, best first, pinned ones first, each with `Heard as` its aliases.
- `words-add`: a word with sounds-like spellings joins the top of the list at once.
- `words-pin`, `words-remove`: a pin keeps a word whatever the limits; a removal outlives rebuilds.
- `words-take`: the ear merges the lexicon into every take's hints, so an alias snaps to its word.

## How to get to it (user POV)

- Phone page, Settings, `Words`, `See words`. `Back` returns to the phone page.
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

## Gotchas

- The ear reads the lexicon file again whenever it changes, so a journey can seed it while an
  ear from an earlier journey still runs.
- The phone's edits go to `.sim/ear-data/lexicon-edits.json`, which each ear journey clears.
- The real lexicon is built on bob by `scripts/lexicon.ts` from the operator's own words. Never
  screenshot it: shots use the invented one.
