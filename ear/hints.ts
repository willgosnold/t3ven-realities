// Hint phrases: project names, thread titles and jargon the operator is likely to say.
// correctWithHints snaps near-misses in a transcript to the hint's exact spelling.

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

export function correctWithHints(text: string, hints: readonly string[]): string {
  const words = [...text.matchAll(/[A-Za-z0-9]+(?:['-][A-Za-z0-9]+)*/g)].map((m) => ({ start: m.index, end: m.index + m[0].length, text: m[0] }));
  const found: { start: number; end: number; hint: string; cost: number }[] = [];
  for (const hint of hints) {
    const key = squash(hint);
    if (!key) continue;
    const span = hint.split(/[^A-Za-z0-9]+/).filter(Boolean).length;
    for (let i = 0; i < words.length; i++) {
      for (let n = 1; n <= span + 2 && i + n <= words.length; n++) {
        const window = words.slice(i, i + n);
        const d = distance(squash(window.map((w) => w.text).join(" ")), key);
        if (d <= allowedEdits(key)) found.push({ start: window[0]!.start, end: window.at(-1)!.end, hint, cost: d / key.length });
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
