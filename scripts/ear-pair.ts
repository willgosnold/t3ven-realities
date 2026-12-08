#!/usr/bin/env bun
// Two arms over the same clips, paired: the WER difference (b minus a, in points) with a 95%
// bootstrap interval over clips, for all clips and per set, and names right in each.
//
//   bun scripts/ear-pair.ts <a.json> <b.json> [--a shown] [--b final]
//
// Each file is a RUNS file from scripts/ear-bench.ts or an --out file from scripts/ear-correct.ts.
// Which text is scored: `final` (the default), or `shown`, what the screen ends on: the revision
// when one landed (bench), or the correction when it beat the cutoff (ear-correct).
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { SESSION } from "../src/labs/ear/sentences.ts";
import { REVISE_WITHIN_MS } from "../src/voice/protocol.ts";
import { vocabulary } from "../src/voice/vocabulary.ts";
import { namesRight, wordErrors, words } from "./ear-score.ts";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { a: { type: "string", default: "final" }, b: { type: "string", default: "final" } } });

type Rec = { file: string; text: string; set: string; final: string; revised?: string | null; corrected?: string; ms?: number; error?: string | null };
const pick = (r: Rec, field: string) => (field === "final" ? r.final : (r.revised ?? (r.corrected !== undefined && (r.ms ?? 0) <= REVISE_WITHIN_MS ? r.corrected : r.final)));
const load = (f: string) => new Map((JSON.parse(readFileSync(f, "utf8")) as Rec[]).map((r) => [r.file, r]));
const [A, B] = [load(positionals[0]!), load(positionals[1]!)];
const pairs = [...A.values()].filter((a) => B.has(a.file) && !a.error && !B.get(a.file)!.error).map((a) => {
  const b = B.get(a.file)!;
  return { set: a.set, n: words(a.text).length, ea: wordErrors(a.text, pick(a, values.a!)), eb: wordErrors(a.text, pick(b, values.b!)), a, b };
});

/** Seeded, so a rerun prints the same interval. */
let seed = 1;
const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

function diff(ps: typeof pairs) {
  const point = (s: typeof ps) => (100 * s.reduce((x, p) => x + p.eb - p.ea, 0)) / s.reduce((x, p) => x + p.n, 0);
  const boots = Array.from({ length: 2000 }, () => point(Array.from(ps, () => ps[Math.floor(random() * ps.length)]!))).sort((x, y) => x - y);
  const wer = (k: "ea" | "eb") => +((100 * ps.reduce((x, p) => x + p[k], 0)) / ps.reduce((x, p) => x + p.n, 0)).toFixed(1);
  return { clips: ps.length, a: wer("ea"), b: wer("eb"), diff: +point(ps).toFixed(1), lo: +boots[50]!.toFixed(1), hi: +boots[1949]!.toFixed(1), b_better: ps.filter((p) => p.eb < p.ea).length, b_worse: ps.filter((p) => p.eb > p.ea).length };
}

const names = vocabulary(SESSION);
const right = (field: string, side: "a" | "b") => pairs.flatMap((p) => namesRight(p.a.text, pick(p[side], field), names));
const [na, nb] = [right(values.a!, "a"), right(values.b!, "b")];
const sets = [...new Set(pairs.map((p) => p.set))].sort();
console.log(JSON.stringify({ a: `${positionals[0]} (${values.a})`, b: `${positionals[1]} (${values.b})`, all: diff(pairs), ...Object.fromEntries(sets.map((s) => [s, diff(pairs.filter((p) => p.set === s))])), names_a: `${na.filter(Boolean).length}/${na.length}`, names_b: `${nb.filter(Boolean).length}/${nb.length}` }, null, 1));
