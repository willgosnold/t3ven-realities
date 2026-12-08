#!/usr/bin/env bun
// Measures the ear's correction pass (ear/revise.ts) on finals the bench saved
// (RUNS=... bun scripts/ear-bench.ts): the same reviser the ear runs, one utterance at a time.
//
//   bun scripts/ear-correct.ts <runs.json> [--vocabulary] [--lexicon file] [--t3] [--model haiku|sonnet|opus] [--effort low] [--limit n] [--out corrected.json]
//
// --t3 runs T3 Code's cleanup instead (src/t3/speech.ts, POST /api/voice/post-process at
// VITE_T3_ORIGIN): its default prompt and the model T3's settings choose, with the vocabulary as
// custom words and the recent lines as the draft.
// --vocabulary sends the session vocabulary and recent lines (src/labs/ear/sentences.ts), as the
// app does for words to a thread. --lexicon adds what the ear adds: the session's words with the
// lexicon's aliases, and the lexicon's words that sound close to the take. Names are scored
// against the session's vocabulary, or the held-out words when the runs are the held-out set. Prints raw and corrected WER and names, how long each
// correction took, and how many the ear would drop at its REVISE_WITHIN_MS deadline. SHOW=1
// prints each correction.
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { asWords, near } from "../ear/hints.ts";
import { claudeBin, claudeReviser } from "../ear/revise.ts";
import { t3Cleanup } from "../src/t3/speech.ts";
import { HELD_OUT } from "../src/labs/ear/heldout.ts";
import { SESSION } from "../src/labs/ear/sentences.ts";
import { decodeLexicon, EAR_LIMITS, forTake } from "../src/voice/lexicon.ts";
import { REVISE_WITHIN_MS } from "../src/voice/protocol.ts";
import { vocabulary } from "../src/voice/vocabulary.ts";
import { namesRight, wordErrors, words } from "./ear-score.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { vocabulary: { type: "boolean", default: false }, lexicon: { type: "string" }, t3: { type: "boolean", default: false }, model: { type: "string", default: "haiku" }, effort: { type: "string", default: "low" }, limit: { type: "string" }, out: { type: "string" } },
});

type RunRecord = { text: string; final: string; set: string };
const runs = (JSON.parse(readFileSync(positionals[0]!, "utf8")) as RunRecord[]).slice(0, values.limit ? Number(values.limit) : undefined);
const session = values.vocabulary ? vocabulary(SESSION) : [];
const lexicon = values.lexicon ? decodeLexicon(JSON.parse(readFileSync(values.lexicon, "utf8"))).entries : [];
const merged = forTake(session, lexicon, EAR_LIMITS);
const own = new Set(session);
/** What the ear tells the model for this final: the session's words, and the lexicon's that sound close. */
const contextFor = (final: string) => ({
  vocabulary: lexicon.length ? [...merged.filter((w) => own.has(w.term)), ...near(final, merged.filter((w) => !own.has(w.term)))] : asWords(session),
  recent: values.vocabulary ? SESSION.activity.slice(0, 18) : [],
});
const names = runs[0]?.set === "heldout" ? HELD_OUT.map((h) => h.term) : vocabulary(SESSION);
const told: number[] = [];
const cleanup = values.t3 ? t3Cleanup({ origin: process.env.VITE_T3_ORIGIN ?? "", token: process.env.VITE_T3_TOKEN ?? "" }) : null;
const bin = claudeBin();
if (!cleanup && !bin) throw new Error("no claude CLI: set CLAUDE_BIN");
const reviser = cleanup
  ? { revise: (text: string, c: ReturnType<typeof contextFor>) => cleanup(text, { words: c.vocabulary, context: c.recent }), close() {} }
  : claudeReviser(bin!, { model: values.model as "haiku", effort: values.effort as "low" });

const out: (RunRecord & { corrected: string; ms: number })[] = [];
for (const [i, r] of runs.entries()) {
  await Bun.sleep(cleanup ? 1000 : 5000); // takes come at least five seconds apart, so the next process is warm
  const t0 = performance.now();
  const context = contextFor(r.final);
  told.push(context.vocabulary.length - own.size);
  const corrected = r.final ? ((await reviser.revise(r.final, context)) ?? r.final) : "";
  const ms = Math.round(performance.now() - t0);
  out.push({ ...r, corrected, ms });
  if (process.env.SHOW && corrected !== r.final) console.error(`${i} ${ms}ms\n  ref ${r.text}\n  raw ${r.final}\n  fix ${corrected}`);
}
reviser.close();
if (values.out) writeFileSync(values.out, JSON.stringify(out, null, 1));

type Out = (typeof out)[number];
const quantile = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))]!;
const shown = (r: Out) => (r.ms <= REVISE_WITHIN_MS ? r.corrected : r.final);
const wer = (rs: Out[], pick: (r: Out) => string) => +((100 * rs.reduce((a, r) => a + wordErrors(r.text, pick(r)), 0)) / rs.reduce((a, r) => a + words(r.text).length, 0)).toFixed(1);
const named = (pick: (r: Out) => string) => {
  const n = out.flatMap((r) => namesRight(r.text, pick(r), names));
  return `${n.filter(Boolean).length}/${n.length}`;
};
const better = out.filter((r) => wordErrors(r.text, shown(r)) < wordErrors(r.text, r.final)).length;
const worse = out.filter((r) => wordErrors(r.text, shown(r)) > wordErrors(r.text, r.final)).length;
const sets = [...new Set(out.map((r) => r.set))].sort();
console.log(JSON.stringify({
  corrector: cleanup ? "t3" : "ear", model: cleanup ? null : values.model, effort: cleanup ? null : values.effort, clips: out.length, vocabulary: values.vocabulary, lexicon: lexicon.length,
  lexicon_words_told_p50: quantile(told, 0.5), lexicon_words_told_max: Math.max(...told),
  ms_max: Math.max(...out.map((r) => r.ms)),
  ms_p50: quantile(out.map((r) => r.ms), 0.5), ms_p90: quantile(out.map((r) => r.ms), 0.9), dropped: out.filter((r) => r.ms > REVISE_WITHIN_MS).length,
  clips_better: better, clips_worse: worse,
  wer_raw: wer(out, (r) => r.final), wer_shown: wer(out, shown), wer_no_cutoff: wer(out, (r) => r.corrected),
  ...Object.fromEntries(sets.flatMap((s) => [[`raw_${s}`, wer(out.filter((r) => r.set === s), (r) => r.final)], [`shown_${s}`, wer(out.filter((r) => r.set === s), shown)]])),
  names_raw: named((r) => r.final), names_shown: named(shown), names_no_cutoff: named((r) => r.corrected),
}));
