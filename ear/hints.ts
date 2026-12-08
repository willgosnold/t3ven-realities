// Hint phrases: project names, thread titles, branches, files and identifiers the operator is
// likely to say, and the lexicon's words with the spellings the recogniser writes for them.
// correctWithHints snaps near-misses in a transcript to the hint's exact spelling.
import type { Word } from "../src/voice/lexicon.ts";

const NUMBERS: Record<string, string> = { zero: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10" };

/** Lowercase letters and digits only, spoken numbers as digits: "T three PO" and "T-3PO" both give "t3po". */
export function squash(s: string): string {
  return s
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .map((w) => NUMBERS[w] ?? w)
    .join("");
}

function distance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length]!;
}

/** Edits a near-miss may differ by. Short keys must match exactly, or "when" would become "Qwen". */
const allowedEdits = (key: string) => (key.length >= 9 ? 2 : key.length >= 6 ? 1 : 0);

/**
 * The ways a hint can come out of the recognizer, squashed. `tail` must be heard exactly and is
 * not forgiven: a file hint matches only with its extension, so "opens" never becomes "open.ts".
 */
interface Form {
  body: string;
  tail: string;
  /** Most words the recognizer could split it into. */
  words: number;
  /** An alias: what the recogniser wrote for the word, so it must come back exactly. */
  exact?: boolean;
}

/** How it sounds: camelCase split, and . / _ said as words. */
const spoken = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/\./g, " dot ").replace(/\//g, " slash ").replace(/_/g, " ");

function forms({ term, aliases }: Word): Form[] {
  const heard = aliases.map((a) => ({ body: squash(a), tail: "", words: a.split(/\s+/).length, exact: true }));
  return [...spelled(term), ...heard];
}

function spelled(hint: string): Form[] {
  const file = /^(.+)\.([A-Za-z0-9]{1,5})$/.exec(hint);
  // Letter and digit runs count too, so "T-3PO" may be heard as the three words "T three PO".
  const words = Math.max(spoken(hint).split(/[^A-Za-z0-9]+/).filter(Boolean).length, hint.match(/[A-Za-z]+|[0-9]+/g)?.length ?? 1);
  if (file) {
    const [, stem, ext] = file as unknown as [string, string, string];
    const e = squash(ext);
    return [
      { body: squash(stem), tail: e, words },
      { body: squash(spoken(stem)), tail: `dot${e}`, words },
    ];
  }
  const plain = squash(hint);
  const said = squash(spoken(hint));
  return said === plain ? [{ body: plain, tail: "", words }] : [{ body: plain, tail: "", words }, { body: said, tail: "", words }];
}

/** The most words one hint may span in a transcript. */
const MAX_SPAN = 10;

type Match = { start: number; end: number; hint: string; cost: number };

/** Spans of `text` that sound like a word, each with its cost: edits per letter. `slack` widens what counts. */
function matches(text: string, hints: readonly Word[], slack: (body: string) => number): Match[] {
  const words = [...text.matchAll(/[A-Za-z0-9]+(?:['-][A-Za-z0-9]+)*/g)].map((m) => ({ start: m.index, end: m.index + m[0].length, text: m[0] }));
  const found: Match[] = [];
  /** heard[i][n - 1]: words i to i + n - 1, squashed. */
  const heard = words.map((_, i) => {
    const out: string[] = [];
    for (let n = 1, acc = ""; i + n <= words.length && n <= MAX_SPAN; n++) out.push((acc += squash(words[i + n - 1]!.text)));
    return out;
  });
  for (const hint of hints) {
    for (const { body, tail, words: span, exact } of forms(hint)) {
      if (!body) continue;
      const allowed = exact ? 0 : slack(body);
      for (let i = 0; i < words.length; i++) {
        // A short word never spans more words than it has parts: "is it" is not "Isit".
        const most = body.length < 6 && !exact ? span : span + 2;
        for (let n = 1; n <= most && n <= heard[i]!.length; n++) {
          const said = heard[i]![n - 1]!;
          if (Math.abs(said.length - body.length - tail.length) > allowed + 1) continue;
          const start = words[i]!.start, end = words[i + n - 1]!.end;
          // Where the recognizer wrote a file name itself ("open.tes"), its extension may be one letter off.
          const dotted = tail && n > 1 && text.slice(start, end).includes(".");
          const d = dotted ? distance(said, body + tail) : said.endsWith(tail) ? distance(said.slice(0, said.length - tail.length), body) : Infinity;
          if (d <= allowed + (dotted ? 1 : 0)) found.push({ start, end, hint: hint.term, cost: d / (body.length + tail.length) });
        }
      }
    }
  }
  return found;
}

export function correctWithHints(text: string, hints: readonly Word[]): string {
  const found = matches(text, hints, allowedEdits);
  found.sort((a, b) => a.cost - b.cost || b.end - b.start - (a.end - a.start));
  const chosen: Match[] = [];
  for (const f of found) if (!chosen.some((c) => f.start < c.end && c.start < f.end)) chosen.push(f);
  chosen.sort((a, b) => b.start - a.start);
  let out = text;
  for (const c of chosen) out = out.slice(0, c.start) + c.hint + out.slice(c.end);
  return out;
}

/**
 * The words that sound close to something in `text`, a looser test than a snap: about a third
 * of the letters may differ. The correction pass is told these, not the whole lexicon.
 */
export function near(text: string, hints: readonly Word[]): Word[] {
  const close = new Set(matches(text, hints, (body) => Math.max(1, Math.round(body.length / 3))).map((m) => m.hint));
  return hints.filter((h) => close.has(h.term));
}

/** Plain strings as words without aliases. */
export const asWords = (hints: readonly string[]): Word[] => hints.map((term) => ({ term, aliases: [] }));
