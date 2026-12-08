// How the operator's own voice teaches the lexicon. Each recording keeps what the recogniser
// wrote for it with no hints; the evidence is worked out from that and the sentence whenever the
// lexicon is read, against whatever words it holds then, so a word mined tomorrow learns from
// yesterday's recordings with no decode. Real evidence outranks the synthetic probe (`effective`
// in src/voice/lexicon.ts). Nothing here leaves this machine.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { keyOf, type Learned } from "../src/voice/lexicon.ts";
import { wavPcm16 } from "../src/voice/wav.ts";
import type { English } from "./english.ts";
import { squash } from "./hints.ts";
import { goodAlias, heardRight } from "./mine.ts";

/** A recording: the sentence the operator read, and what the recogniser wrote for it with no hints. */
export interface Recording {
  readonly text: string;
  readonly heard: string;
}

/** One mention of a word in a recording: what the recogniser wrote for it, and whether that is the word. */
export interface Mention {
  readonly term: string;
  readonly span: string;
  readonly right: boolean;
}

/** A text's words split at every mark, with where each sits: "t3ven-realities" is two parts, "Xiomara's" one. */
function parts(text: string): { key: string; start: number; end: number }[] {
  return [...text.matchAll(/[\p{L}\p{N}]+(?:'\p{L}+)?/gu)]
    .map((m) => {
      const word = m[0].replace(/'s$/i, "");
      return { key: squash(word), start: m.index, end: m.index + word.length };
    })
    .filter((p) => p.key);
}

/** For each reference part the hypothesis has too, the index of its part there, by edit distance. */
function matched(r: readonly string[], h: readonly string[]): Map<number, number> {
  const d = Array.from({ length: r.length + 1 }, (_, i) => Array.from({ length: h.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= r.length; i++) for (let j = 1; j <= h.length; j++) d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (r[i - 1] === h[j - 1] ? 0 : 1));
  const pairs = new Map<number, number>();
  for (let i = r.length, j = h.length; i > 0 && j > 0; ) {
    if (r[i - 1] === h[j - 1] && d[i]![j] === d[i - 1]![j - 1]) pairs.set(--i, --j);
    else if (d[i]![j] === d[i - 1]![j - 1]! + 1) i--, j--;
    else if (d[i]![j] === d[i - 1]![j]! + 1) i--;
    else j--;
  }
  return pairs;
}

/**
 * What the recogniser wrote for each mention of each word in a recording. A mention counts only
 * when the words either side of it came back right, so the text between them is the word's and
 * nothing else's; elsewhere the recording says nothing about it. A word inside a longer name
 * counts too: "onnx" in "sherpa-onnx-node".
 */
export function mentions(rec: Recording, terms: readonly string[]): Mention[] {
  const ref = parts(rec.text), hyp = parts(rec.heard);
  const r = ref.map((p) => p.key), h = hyp.map((p) => p.key);
  const between = (from: number, to: number) => (to > from ? rec.heard.slice(hyp[from]!.start, hyp[to - 1]!.end) : "");
  let pairs: Map<number, number> | null = null;
  const out: Mention[] = [];
  for (const term of terms) {
    const t = parts(term).map((p) => p.key);
    if (!t.length) continue;
    for (let a = 0; a + t.length <= r.length; a++) {
      if (!t.every((x, k) => r[a + k] === x)) continue;
      const b = a + t.length;
      pairs ??= matched(r, h);
      const from = a === 0 ? 0 : pairs.has(a - 1) ? pairs.get(a - 1)! + 1 : null;
      const to = b === r.length ? h.length : pairs.has(b) ? pairs.get(b)! : null;
      if (from !== null && to !== null && to >= from) {
        const span = between(from, to);
        out.push({ term, span, right: heardRight(span, term) });
        continue;
      }
      // The neighbours came back wrong, but the word itself may have come back whole.
      const first = pairs.get(a);
      if (first === undefined || !t.every((_, k) => pairs!.get(a + k) === first + k)) continue;
      const span = between(first, first + t.length);
      if (heardRight(span, term)) out.push({ term, span, right: true });
    }
  }
  return out;
}

/**
 * Each word's evidence from the operator's recordings: how often it came back right, what it came
 * back as instead, and which of those are safe to snap (`goodAlias`, as for the probe's). Without
 * the English word list none is: a plain word must never become an alias.
 */
export function learn(recordings: Iterable<Recording>, terms: readonly string[], english: English | null): Map<string, Learned> {
  const unique = [...new Map(terms.map((t) => [keyOf(t), t])).values()];
  const tally = new Map<string, { term: string; right: number; of: number; wrong: Map<string, { span: string; n: number }> }>();
  for (const rec of recordings)
    for (const m of mentions(rec, unique)) {
      const k = keyOf(m.term);
      const t = tally.get(k) ?? { term: m.term, right: 0, of: 0, wrong: new Map() };
      t.of++;
      if (m.right) t.right++;
      else if (m.span) t.wrong.set(keyOf(m.span), { span: t.wrong.get(keyOf(m.span))?.span ?? m.span, n: (t.wrong.get(keyOf(m.span))?.n ?? 0) + 1 });
      tally.set(k, t);
    }
  const out = new Map<string, Learned>();
  for (const [k, t] of tally) {
    const wrong = [...t.wrong.values()].sort((a, b) => b.n - a.n || a.span.localeCompare(b.span));
    out.set(k, {
      voice: { right: t.right, of: t.of, heard: wrong.map((w) => w.span).slice(0, 8) },
      aliases: english ? wrong.filter((w) => goodAlias(w.span, t.term, english, w.n)).map((w) => w.span).slice(0, 8) : [],
    });
  }
  return out;
}

/** 16 kHz mono float samples from WAV bytes. */
export function samplesOf(wav: Uint8Array): Float32Array {
  const s16 = new Int16Array(wavPcm16(wav).slice().buffer);
  return Float32Array.from(s16, (v) => v / 32768);
}

/** The corpus's recordings by name, oldest first: `<name>.json` with its text beside `<name>.wav`. */
export function corpusRecordings(dir: string): { name: string; text: string; wav: string }[] {
  let files: string[];
  try {
    files = readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
  } catch {
    return [];
  }
  return files.flatMap((f) => {
    try {
      const { text } = JSON.parse(readFileSync(join(dir, f), "utf8")) as { text?: unknown };
      const name = f.slice(0, -".json".length);
      return typeof text === "string" && text ? [{ name, text, wav: join(dir, `${name}.wav`) }] : [];
    } catch {
      return [];
    }
  });
}

/**
 * Teaches the lexicon from every recording in the corpus the store has no transcript of from the
 * running engine: on the ear's start, and again on any later start, which then finds none to do.
 * One at a time, so a live utterance waits for at most one decode. Returns how many it decoded.
 */
export async function learnCorpus(dir: string, store: { knows(name: string): boolean; heard(name: string, text: string, heard: string): unknown }, decode: (samples: Float32Array) => Promise<string>): Promise<number> {
  let n = 0;
  for (const r of corpusRecordings(dir)) {
    if (store.knows(r.name) || !existsSync(r.wav)) continue;
    store.heard(r.name, r.text, await decode(samplesOf(new Uint8Array(readFileSync(r.wav)))));
    n++;
  }
  return n;
}
