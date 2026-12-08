// How scripts/ear-bench.ts scores a transcript against its reference. Engines write numbers,
// punctuation and case differently (Parakeet "ten", Whisper "10."), so both sides are normalized
// the same way before counting: lowercase, punctuation dropped, numbers as words, fillers dropped,
// contractions written out, a few spellings unified, and a few compounds counted as one word.
import { squash } from "../ear/hints.ts";

const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const ORDINAL: Record<string, string> = { one: "first", two: "second", three: "third", five: "fifth", eight: "eighth", nine: "ninth", twelve: "twelfth" };

function spell(n: number): string {
  if (n < 20) return ONES[n]!;
  if (n < 100) return `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ""}`;
  if (n < 1000) return `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` ${spell(n % 100)}` : ""}`;
  if (n < 1_000_000) return `${spell(Math.floor(n / 1000))} thousand${n % 1000 ? ` ${spell(n % 1000)}` : ""}`;
  return `${spell(Math.floor(n / 1_000_000))} million${n % 1_000_000 ? ` ${spell(n % 1_000_000)}` : ""}`;
}

function ordinal(words: string): string {
  const parts = words.split(" ");
  const last = parts.pop()!;
  const o = ORDINAL[last] ?? (last.endsWith("y") ? `${last.slice(0, -1)}ieth` : `${last}th`);
  return [...parts, o].join(" ");
}

const COMPOUNDS: [RegExp, string][] = [[/\btype script\b/g, "typescript"], [/\bwork tree\b/g, "worktree"], [/\bweb socket\b/g, "websocket"], [/\bback off\b/g, "backoff"]];
const SAME: Record<string, string> = { ok: "okay", mr: "mister", mrs: "missus", dr: "doctor", colour: "color", favourite: "favorite", centre: "center", programme: "program", realise: "realize", organise: "organize" };
const FILLERS = new Set(["uh", "um", "er", "erm", "hmm", "mm", "mhm", "ah", "huh"]);
/** Contractions written out, so "He's" and "He is" score the same. A noun's possessive 's stays. */
const CONTRACTIONS: [RegExp, string][] = [
  [/\b(can)'t\b/g, "can not"], [/\bwon't\b/g, "will not"], [/\bshan't\b/g, "shall not"], [/\bcannot\b/g, "can not"], [/n't\b/g, " not"],
  [/\blet's\b/g, "let us"], [/\bi'm\b/g, "i am"], [/'re\b/g, " are"], [/'ve\b/g, " have"], [/'ll\b/g, " will"], [/'d\b/g, " would"],
  [/\b(he|she|it|that|there|here|what|who|where|how)'s\b/g, "$1 is"],
];

/** The words a transcript is scored on. */
export function words(s: string): string[] {
  let t = s
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/(\d),(\d{3})/g, "$1$2")
    .replace(/%/g, " percent")
    .replace(/&/g, " and ")
    .replace(/\b(\d+)(st|nd|rd|th)\b/g, (_, d: string) => ordinal(spell(Number(d))))
    .replace(/\b(\d+)\.(\d+)\b/g, (_, a: string, b: string) => `${spell(Number(a))} point ${[...b].map((c) => ONES[Number(c)]).join(" ")}`)
    .replace(/\b\d{1,9}\b/g, (d) => spell(Number(d)))
    .replace(/[-_/]/g, " ")
    .replace(/[^a-z0-9' ]/g, " ")
    .replace(/\s+/g, " ");
  for (const [re, w] of [...COMPOUNDS, ...CONTRACTIONS]) t = t.replace(re, w);
  return t
    .split(" ")
    .map((w) => w.replace(/^'+|'+$/g, ""))
    .filter((w) => w && !FILLERS.has(w))
    .map((w) => SAME[w] ?? w);
}

/** Word-level edit distance between reference and hypothesis. */
export function wordErrors(ref: string, hyp: string): number {
  const r = words(ref), h = words(hyp);
  let prev = Array.from({ length: h.length + 1 }, (_, j) => j);
  for (let i = 1; i <= r.length; i++) {
    const row = [i];
    for (let j = 1; j <= h.length; j++) row[j] = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + (r[i - 1] === h[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[h.length]!;
}

/** For each name the reference contains, whether the hypothesis spells it right (squashed, as the hints match). */
export function namesRight(ref: string, hyp: string, names: readonly string[]): boolean[] {
  const r = squash(ref), h = squash(hyp);
  return names.filter((n) => squash(n) && r.includes(squash(n))).map((n) => h.includes(squash(n)));
}

/**
 * The terms a hypothesis spells as written, as whole words, that its reference does not have in
 * any spelling: a plain word turned into a term. A snap writes the term's exact spelling, so words
 * the recogniser wrote itself that only squash to a term ("in so") are not counted.
 */
export function falseSnaps(ref: string, hyp: string, terms: readonly string[]): string[] {
  const spans = (text: string) => {
    const toks = text.split(/[^A-Za-z0-9]+/).filter(Boolean).map(squash);
    const out = new Set<string>();
    for (let i = 0; i < toks.length; i++) for (let j = i, acc = ""; j < toks.length && j < i + 10; j++) out.add((acc += toks[j]));
    return out;
  };
  const r = spans(ref);
  const written = (t: string) => new RegExp(`(^|[^A-Za-z0-9])${t.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}($|[^A-Za-z0-9])`, "i").test(hyp);
  return terms.filter((t) => squash(t) && written(t) && !r.has(squash(t)));
}
