#!/usr/bin/env bun
// What the operator's own voice teaches the lexicon, measured by the rules in docs/EAR.md (Your
// own voice, rules 7 to 9). Reads the operator's recordings, the lexicon and the real-speech
// stand-in; writes nothing. Decodes on this machine with no hints, then snaps each final with each
// set of hints, as the ear's final does. Prints counts only, never a word.
//
//   nice bun scripts/ear-own-words.ts [--corpus dir] [--lexicon file] [--fine file] [--public dir] [--engine parakeet] [--threads 2]
//
// --fine takes the miner's `fine` words from another lexicon file, such as a rebuild in a private
// folder, when the one measured predates them.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { english } from "../ear/english.ts";
import { asWords, correctWithHints } from "../ear/hints.ts";
import { corpusRecordings, learn, samplesOf } from "../ear/learn.ts";
import { dataDir } from "../ear/models.ts";
import { rawRecogniser } from "../ear/probe.ts";
import { SESSION } from "../src/labs/ear/sentences.ts";
import { decodeLexicon, EAR_LIMITS, effective, forTake, keyOf, NO_EDITS, type Lexicon, type Shown, type Word } from "../src/voice/lexicon.ts";
import { vocabulary } from "../src/voice/vocabulary.ts";
import { falseSnaps, namesRight, wordErrors, words } from "./ear-score.ts";

const { values } = parseArgs({
  options: {
    corpus: { type: "string", default: join(dataDir(), "corpus") },
    lexicon: { type: "string", default: join(dataDir(), "lexicon.json") },
    fine: { type: "string" },
    public: { type: "string", default: join(dataDir(), "public") },
    engine: { type: "string", default: "parakeet" },
    threads: { type: "string", default: "2" },
  },
});

const read = (f: string) => JSON.parse(readFileSync(f, "utf8")) as unknown;
const mined = decodeLexicon(read(values.lexicon!));
const inLexicon = new Set(mined.entries.map((e) => keyOf(e.term)));
const today: Lexicon = { ...mined, fine: (values.fine ? decodeLexicon(read(values.fine)).fine : mined.fine).filter((e) => !inLexicon.has(keyOf(e.term))) };
const terms = [...today.entries, ...today.fine].map((e) => e.term);
const eng = await english();
const decode = await rawRecogniser(Number(values.threads), values.engine);

interface Clip {
  text: string;
  heard: string;
}
async function decodeAll(files: { text: string; wav: string }[]): Promise<Clip[]> {
  const out: Clip[] = [];
  for (const f of files) out.push({ text: f.text, heard: await decode(samplesOf(new Uint8Array(readFileSync(f.wav))), []) });
  return out;
}

const starter = corpusRecordings(values.corpus!).filter((r) => (read(join(values.corpus!, `${r.name}.json`)) as { set?: string }).set !== "words");
const t0 = performance.now();
const clips = await decodeAll(starter);
const session = vocabulary(SESSION);
const NAMES = [...new Map([...session, ...terms].map((t) => [keyOf(t), t])).values()];
const todayShown = effective(today, NO_EDITS);

function score(cs: readonly Clip[], hints: readonly Word[]) {
  let right = 0, of = 0, errors = 0, said = 0, snaps = 0;
  for (const c of cs) {
    const final = correctWithHints(c.heard, hints);
    const names = namesRight(c.text, final, NAMES);
    right += names.filter(Boolean).length;
    of += names.length;
    errors += wordErrors(c.text, final);
    said += words(c.text).length;
    snaps += falseSnaps(c.text, final, hints.map((h) => h.term)).length;
  }
  return { right, of, errors, said, snaps };
}
const wer = (s: { errors: number; said: number }) => +((100 * s.errors) / s.said).toFixed(1);
const learnedFrom = (cs: readonly Clip[]): Shown => effective(today, NO_EDITS, learn(cs, terms, eng));

const CONDITIONS = ["session", "today", "learned"] as const;
const folds = [0, 1, 2, 3].map((k) => {
  const held = clips.filter((_, i) => i % 4 === k);
  const after = learnedFrom(clips.filter((_, i) => i % 4 !== k));
  const hints = { session: asWords(session), today: forTake(session, todayShown.entries, EAR_LIMITS), learned: forTake(session, after.entries, EAR_LIMITS) };
  return Object.fromEntries(CONDITIONS.map((c) => [c, score(held, hints[c])])) as Record<(typeof CONDITIONS)[number], ReturnType<typeof score>>;
});
const pooled = Object.fromEntries(
  CONDITIONS.map((c) => {
    const s = folds.reduce((a, f) => ({ right: a.right + f[c].right, of: a.of + f[c].of, errors: a.errors + f[c].errors, said: a.said + f[c].said, snaps: a.snaps + f[c].snaps }), { right: 0, of: 0, errors: 0, said: 0, snaps: 0 });
    return [c, { names: `${s.right}/${s.of}`, wer: wer(s), falseSnaps: s.snaps }];
  }),
);
const spread = (f: (fold: (typeof folds)[number]) => number) => {
  const xs = folds.map(f);
  return { perFold: xs, min: Math.min(...xs), max: Math.max(...xs) };
};

// Rule 8: what the 40 change.
const all = learn(clips, terms, eng);
const after = effective(today, NO_EDITS, all);
const before = new Map(todayShown.entries.map((e) => [keyOf(e.term), e]));
const replaced = after.entries.filter((e) => e.voice && e.voice.right < e.voice.of && before.has(keyOf(e.term)));
const changes = {
  entries: todayShown.entries.length,
  fineWords: today.fine.length,
  wordsWithEvidence: all.size,
  heardRightEveryTime: [...all.values()].filter((l) => l.voice.right === l.voice.of).length,
  heardWrong: [...all.values()].filter((l) => l.voice.right < l.voice.of).length,
  mentions: [...all.values()].reduce((a, l) => a + l.voice.of, 0),
  mentionsRight: [...all.values()].reduce((a, l) => a + l.voice.right, 0),
  realAliases: [...all.values()].reduce((a, l) => a + l.aliases.length, 0),
  entriesGiveUpSlot: after.confirmed.filter((e) => before.has(keyOf(e.term))).length,
  entriesAliasesReplaced: replaced.filter((e) => e.aliases.join("\n") !== before.get(keyOf(e.term))!.aliases.join("\n")).length,
  syntheticAliasesDropped: replaced.reduce((a, e) => a + before.get(keyOf(e.term))!.aliases.filter((x) => !e.aliases.includes(x)).length, 0),
  realAliasesAdded: replaced.reduce((a, e) => a + e.aliases.filter((x) => !before.get(keyOf(e.term))!.aliases.includes(x)).length, 0),
  fineWordsTakeSlot: after.entries.filter((e) => !before.has(keyOf(e.term))).length,
  entriesAfter: after.entries.length,
  guessedBefore: todayShown.entries.filter((e) => !e.voice && !e.corrected).length,
};

// Rule 9: false snaps on the real-speech stand-in.
const pub = read(join(values.public!, "index.json")) as { file: string; text: string }[];
const publicClips = await decodeAll(pub.map((c) => ({ text: c.text, wav: c.file.startsWith("/") ? c.file : join(values.public!, c.file) })));
const publicScore = (shown: Shown) => {
  const s = score(publicClips, forTake([], shown.entries, EAR_LIMITS));
  return { wer: wer(s), falseSnaps: s.snaps };
};

console.log(JSON.stringify({
  engine: values.engine,
  clips: clips.length,
  heldOut: { pooled, folds: folds.map((f) => Object.fromEntries(CONDITIONS.map((c) => [c, { names: `${f[c].right}/${f[c].of}`, wer: wer(f[c]), falseSnaps: f[c].snaps }]))) },
  learnedMinusToday: {
    names: spread((f) => f.learned.right - f.today.right),
    werPoints: spread((f) => +(wer(f.learned) - wer(f.today)).toFixed(1)),
  },
  changes,
  public: { clips: publicClips.length, today: publicScore(todayShown), learned: publicScore(after) },
  seconds: +((performance.now() - t0) / 1000).toFixed(1),
}, null, 1));
process.exit(0);
