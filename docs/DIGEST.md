# The digest

When a card on Now stops with a finished or failed turn, the digest service (`digest/`) writes
what happened in at most four lines of 40 characters. No working agent is asked for a summary and
nothing is added to the operator's words. Suggested replies come from T3 Code's own suggestion.

## Rules, written before the runs

The turns: `scripts/digest-collect.ts`, the five sets `docs/T3PO.md` used (easy, hard, long,
fail, question), two reps (three for long), on Claude Haiku, Sonnet and Opus 5.5 and Codex
GPT-6.1 Terra, sent as said with nothing added. A turn that asks with the question tool is an
asking card, which needs no digest, and is left out.

The judge: a fresh Claude Opus 5.5 call per question (`scripts/digest-eval.ts judge`), which sees
the request and the full reply, then the candidates under shuffled letters, never which source or
model wrote one.

1. **Digest against first lines.** Candidates per turn: the reply's first four screen lines (what
   a card shows without a digest), the Haiku digest and the Sonnet digest, each as a card would
   show it (a reply that fits or holds an old block is its own digest; a rejected digest shows
   first lines). A candidate passes a turn when the judge says yes to both: the operator knows
   what happened, and whether they must act. Haiku **clearly beats** first lines when, over the
   turns that need a model call, its pass rate is at least 15 points higher and it is not behind
   on any set by more than one turn. Otherwise the service ships with the model Off, which shows
   first lines, and this file says so.
2. **T3 Code's suggestion.** Per set and per model: present, sendable by the judge, and its
   delay after the run ends. No gate: the decision to use it is made. Where it is silent is
   reported.
3. **The choices lab.** The digest call, on Haiku, may also return up to three choices the reply
   itself offers, in the agent's words. They ship as rows under T3's suggestion only if at least
   95% of them are judged both faithful and sendable, over at least 20 choices. Otherwise the code
   stays out and the numbers stay here.
4. **Delay.** The digest's delay after the turn ends, through the running service on live demo
   threads: median and worst. Reported, no gate: nothing waits on the digest.
