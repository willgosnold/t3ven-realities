#!/usr/bin/env bun
// What the evidence rule changes (docs/EAR.md, Evidence): a lexicon built before it against one
// built after, each a copy of the ear's data. Reads, never writes. Prints counts only, never a
// word or a sentence: entries by evidence, the next round's size and what it is made of, and how
// the hints do on the operator's own recordings, held out four ways as in ear-own-words.ts, for
// the starter set and the "Your words" set apart. The recordings are the ear's own no-hint
// transcripts in voice.json, so nothing is decoded; --corpus says which set each is in.
//
//   bun scripts/lexicon-evidence.ts --before <dir> --after <dir> [--corpus dir]
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { english } from "../ear/english.ts";
import { asWords, correctWithHints } from "../ear/hints.ts";
import { learn, type Recording } from "../ear/learn.ts";
import { lexiconFiles, lexiconStore } from "../ear/lexicon.ts";
import { roundOf, roundWords } from "../ear/round.ts";
import { dataDir } from "../ear/models.ts";
import { decodeEdits, decodeLexicon, EAR_LIMITS, effective, evidenceOf, forTake, keyOf, kept, type Entry, type Lexicon, type Word } from "../src/voice/lexicon.ts";
import { namesRight, wordErrors, words } from "./ear-score.ts";

const { values } = parseArgs({ options: { before: { type: "string" }, after: { type: "string" }, corpus: { type: "string", default: join(dataDir(), "corpus") } } });
if (!values.before || !values.after) throw new Error("--before <dir> --after <dir>");
const read = (f: string) => {
  try {
    return JSON.parse(readFileSync(f, "utf8")) as unknown;
  } catch {
    return null;
  }
};
const lexiconIn = (dir: string) => decodeLexicon(read(lexiconFiles(dir).lexicon));
const editsIn = (dir: string) => decodeEdits(read(lexiconFiles(dir).edits));
const dirs = { before: values.before, after: values.after };
const before = lexiconIn(dirs.before);
const after = lexiconIn(dirs.after);
const eng = await english();

/** Before this change one source, `projects`, held project names, branch words, dependencies and machines alike. */
const projectsOnly = (e: Entry) => e.sources.length === 1 && e.sources[0] === "projects";
const byEvidence = (es: readonly Entry[]) => ({
  entries: es.length,
  uses: es.filter((e) => evidenceOf(e) === "uses").length,
  name: es.filter((e) => evidenceOf(e) === "name").length,
  projectsOnly: es.filter(projectsOnly).length,
  bySource: Object.fromEntries([...new Set(es.flatMap((e) => e.sources))].sort().map((s) => [s, es.filter((e) => e.sources.includes(s)).length])),
});

// The lexicon as each ear would read it today, with everything the operator's voice taught.
const shownBefore = lexiconStore(dirs.before, { english: eng }).shown();
const store = lexiconStore(dirs.after, { english: eng });
const shownAfter = store.shown();
const round = roundOf(shownAfter, store.sentences());
const queued = roundWords(shownAfter);
const inRound = new Map(queued.map((e) => [keyOf(e.term), e]));
const roundTerms = round.flatMap((s) => s.terms.map((t) => inRound.get(keyOf(t))!));
const own = round.filter((s) => store.sentences().get(keyOf(s.terms[0]!)) === s.text).length;

// The operator's recordings, oldest first, held out four ways.
const voice = (read(lexiconFiles(dirs.before).voice) as { recordings?: Record<string, Recording & { engine: string }> } | null)?.recordings ?? {};
const clips = Object.entries(voice)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([name, r]) => ({ ...r, set: (read(join(values.corpus!, `${name}.json`)) as { set?: string } | null)?.set === "words" ? "words" : "operator" }));
const termsOf = (l: Lexicon) => [...l.entries, ...l.fine].map((e) => e.term);
/** Words with evidence under the new rule, and every word either lexicon holds. */
const evidenced = [...after.entries, ...after.fine].filter((e) => evidenceOf(e) !== "none").map((e) => e.term);
const everyTerm = [...new Map([...termsOf(before), ...termsOf(after)].map((t) => [keyOf(t), t])).values()];

type Condition = (train: readonly Recording[]) => Word[];
const hintsOf = (l: Lexicon, dir: string, keep: (e: Entry) => boolean = () => true): Condition => (train) =>
  forTake([], effective(l, editsIn(dir), learn(train, termsOf(l), eng)).entries.filter(keep), EAR_LIMITS);
const CONDITIONS: Record<string, Condition> = {
  none: () => asWords([]),
  today: hintsOf(before, dirs.before),
  todayWithoutProjectsOnly: hintsOf(before, dirs.before, (e) => !projectsOnly(e)),
  newRule: hintsOf(after, dirs.after),
  // The words only a file names, as hints below every other.
  newRuleWithFileWords: (train) =>
    forTake([], [...effective(after, editsIn(dirs.after), learn(train, termsOf(after), eng)).entries, ...after.fine.filter((e) => evidenceOf(e) === "none")], EAR_LIMITS),
};

function score(condition: Condition, set: string | null) {
  const s = { errors: 0, said: 0, evidenced: { right: 0, of: 0 }, every: { right: 0, of: 0 }, hints: 0 };
  for (let k = 0; k < 4; k++) {
    const hints = condition(clips.filter((_, i) => i % 4 !== k));
    s.hints = Math.max(s.hints, hints.length);
    for (const c of clips.filter((c, i) => i % 4 === k && (set === null || c.set === set))) {
      const final = correctWithHints(c.heard, hints);
      s.errors += wordErrors(c.text, final);
      s.said += words(c.text).length;
      for (const [names, tally] of [[evidenced, s.evidenced], [everyTerm, s.every]] as const) {
        const r = namesRight(c.text, final, names);
        tally.right += r.filter(Boolean).length;
        tally.of += r.length;
      }
    }
  }
  return { hints: s.hints, wer: +((100 * s.errors) / s.said).toFixed(2), wordErrors: s.errors, evidencedRight: `${s.evidenced.right}/${s.evidenced.of}`, everyTermRight: `${s.every.right}/${s.every.of}` };
}

console.log(JSON.stringify({
  lexiconFile: { before: byEvidence(before.entries), after: byEvidence(after.entries), afterBench: byEvidence(after.fine) },
  asTheEarReadsIt: { before: byEvidence(shownBefore.entries), after: byEvidence(shownAfter.entries) },
  nextRound: {
    sentences: round.length,
    ownSentences: own,
    templateSentences: round.length - own,
    words: roundTerms.length,
    wordsTheOperatorWrote: roundTerms.filter((e) => e.said > 0).length,
    addedOrPinnedOnly: roundTerms.filter((e) => e.said === 0 && kept(e)).length,
    names: roundTerms.filter((e) => e.said === 0 && !kept(e) && evidenceOf(e) === "name").length,
    other: roundTerms.filter((e) => e.said === 0 && !kept(e) && evidenceOf(e) !== "name").length,
    wordsLeftOut: queued.length - roundTerms.length,
  },
  recordings: { clips: clips.length, starter: clips.filter((c) => c.set === "operator").length, words: clips.filter((c) => c.set === "words").length, evidencedTerms: evidenced.length, everyTerm: everyTerm.length },
  accuracy: Object.fromEntries([null, "operator", "words"].map((set) => [set ?? "all", Object.fromEntries(Object.entries(CONDITIONS).map(([k, c]) => [k, score(c, set)]))])),
}, null, 1));
process.exit(0);
