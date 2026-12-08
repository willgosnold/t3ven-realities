// Hint phrases: project names, thread titles, branches, files and identifiers the operator is
// likely to say. correctWithHints snaps near-misses in a transcript to the hint's exact spelling.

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
}

/** How it sounds: camelCase split, and . / _ said as words. */
const spoken = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/\./g, " dot ").replace(/\//g, " slash ").replace(/_/g, " ");

function forms(hint: string): Form[] {
  const file = /^(.+)\.([A-Za-z0-9]{1,5})$/.exec(hint);
  const words = spoken(hint).split(/[^A-Za-z0-9]+/).filter(Boolean).length;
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

export function correctWithHints(text: string, hints: readonly string[]): string {
  const words = [...text.matchAll(/[A-Za-z0-9]+(?:['-][A-Za-z0-9]+)*/g)].map((m) => ({ start: m.index, end: m.index + m[0].length, text: m[0] }));
  const found: { start: number; end: number; hint: string; cost: number }[] = [];
  /** heard[i][n - 1]: words i to i + n - 1, squashed. */
  const heard = words.map((_, i) => {
    const out: string[] = [];
    for (let n = 1, acc = ""; i + n <= words.length && n <= MAX_SPAN; n++) out.push((acc += squash(words[i + n - 1]!.text)));
    return out;
  });
  for (const hint of hints) {
    for (const { body, tail, words: span } of forms(hint)) {
      if (!body) continue;
      for (let i = 0; i < words.length; i++) {
        for (let n = 1; n <= span + 2 && n <= heard[i]!.length; n++) {
          const said = heard[i]![n - 1]!;
          if (Math.abs(said.length - body.length - tail.length) > allowedEdits(body) + 1) continue;
          const start = words[i]!.start, end = words[i + n - 1]!.end;
          // Where the recognizer wrote a file name itself ("open.tes"), its extension may be one letter off.
          const dotted = tail && n > 1 && text.slice(start, end).includes(".");
          const d = dotted ? distance(said, body + tail) : said.endsWith(tail) ? distance(said.slice(0, said.length - tail.length), body) : Infinity;
          if (d <= allowedEdits(body) + (dotted ? 1 : 0)) found.push({ start, end, hint, cost: d / (body.length + tail.length) });
        }
      }
    }
  }
  found.sort((a, b) => a.cost - b.cost || b.end - b.start - (a.end - a.start));
  const chosen: typeof found = [];
  for (const f of found) if (!chosen.some((c) => f.start < c.end && c.start < f.end)) chosen.push(f);
  chosen.sort((a, b) => b.start - a.start);
  let out = text;
  for (const c of chosen) out = out.slice(0, c.start) + c.hint + out.slice(c.end);
  return out;
}
