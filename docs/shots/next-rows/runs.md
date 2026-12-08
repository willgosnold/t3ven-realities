# NEXT options: compliance runs

## Rules, written before the first full run

- **HUD regression.** The v2 suffix (HUD plus NEXT) keeps the `HUD:` lines if no model has more
  than 1 miss in its 29 easy, hard and long turns, scored by `scripts/t3po-hud-measure.ts` as v1
  was (v1: 29/29 on each of Haiku, Sonnet and Terra). 2 or more misses on a model means the longer
  suffix hurt, and the wording changes before anything ships.
- **NEXT parses.** Of the replies that write a `NEXT:` marker, at least 95% parse.
- **Sensible.** At least 90% of the options shown are judged sendable (T3 Code's own suggestion
  scored 10 of 11 in `docs/research/suggestions.md`).
- **T3 Code's suggestion.** Recommend turning it off if options are present on at least 80% of
  the completed easy and hard turns, where T3 Code would suggest, and on the fail and question
  turns, where it is silent.
- Noise floor: 29 turns a model, so one miss is 3.4 points. A difference of one turn is noise.
