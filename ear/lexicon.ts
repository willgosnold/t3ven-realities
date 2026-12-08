// The lexicon's files beside the ear's data, owner-only. Three writers, three files, so no two
// ever write the same one: the miner writes lexicon.json, the Words page writes
// lexicon-edits.json through the ear, and the ear appends what its corrections changed to
// corrections.jsonl. The ear reads the first two again whenever they change on disk.
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { applyEdit, decodeEdits, decodeLexicon, effective, EMPTY, NO_EDITS, type Edit, type Edits, type Lexicon, type Shown } from "../src/voice/lexicon.ts";
import { squash } from "./hints.ts";

export const lexiconFiles = (dir: string) => ({
  lexicon: join(dir, "lexicon.json"),
  edits: join(dir, "lexicon-edits.json"),
  corrections: join(dir, "corrections.jsonl"),
});

/** Writes a private file whole: a reader never sees half of it. */
export function writePrivate(file: string, text: string) {
  mkdirSync(join(file, ".."), { recursive: true, mode: 0o700 });
  writeFileSync(`${file}.partial`, text, { mode: 0o600 });
  chmodSync(`${file}.partial`, 0o600);
  renameSync(`${file}.partial`, file);
}

/** A file decoded once per change on disk. */
function cached<T>(file: string, decode: (v: unknown) => T, empty: T): () => T {
  let seen: { mtime: number; value: T } | null = null;
  return () => {
    const mtime = existsSync(file) ? statSync(file).mtimeMs : -1;
    if (seen?.mtime === mtime) return seen.value;
    let value = empty;
    try {
      if (mtime >= 0) value = decode(JSON.parse(readFileSync(file, "utf8")));
    } catch {}
    seen = { mtime, value };
    return value;
  };
}

/** A correction's change: what the recogniser wrote and what the correction made of it. */
export interface Pair {
  heard: string;
  wrote: string;
}

const FILLERS = new Set(["um", "uh", "er", "erm", "hmm", "mm", "ah"]);
const tokens = (s: string) => s.split(/\s+/).map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")).filter(Boolean);

/**
 * The words a correction replaced, as pairs, never the sentence: "tail scale" -> "Tailscale".
 * Dropped fillers, punctuation and case alone are not changes; words joined or split are.
 */
export function changedWords(before: string, after: string): Pair[] {
  const a = tokens(before), b = tokens(after);
  const same = (i: number, j: number) => squash(a[i]!) === squash(b[j]!);
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (same(i - 1, j - 1) ? 0 : 1));
  const pairs: Pair[] = [];
  let heard: string[] = [], wrote: string[] = [];
  const flush = () => {
    const h = heard.filter((w) => !FILLERS.has(w.toLowerCase()));
    if (h.length && wrote.length && h.length <= 5 && wrote.length <= 4 && h.join(" ").toLowerCase() !== wrote.join(" ").toLowerCase()) pairs.unshift({ heard: h.join(" "), wrote: wrote.join(" ") });
    heard = [];
    wrote = [];
  };
  for (let i = a.length, j = b.length; i > 0 || j > 0; ) {
    if (i > 0 && j > 0 && same(i - 1, j - 1) && d[i]![j] === d[i - 1]![j - 1]) {
      flush();
      i--, j--;
    } else if (i > 0 && j > 0 && d[i]![j] === d[i - 1]![j - 1]! + 1) heard.unshift(a[--i]!), wrote.unshift(b[--j]!);
    else if (i > 0 && d[i]![j] === d[i - 1]![j]! + 1) heard.unshift(a[--i]!);
    else wrote.unshift(b[--j]!);
  }
  flush();
  return pairs;
}

export interface LexiconStore {
  /** The lexicon as the operator left it. */
  shown(): Shown;
  /** Applies one change from the Words page and returns the result. */
  edit(edit: Edit): Shown;
  /** Notes the words a correction changed. */
  corrected(final: string, revised: string, now?: Date): void;
}

export function lexiconStore(dir: string): LexiconStore {
  const files = lexiconFiles(dir);
  const lexicon = cached<Lexicon>(files.lexicon, decodeLexicon, EMPTY);
  const edits = cached<Edits>(files.edits, decodeEdits, NO_EDITS);
  return {
    shown: () => effective(lexicon(), edits()),
    edit(change) {
      writePrivate(files.edits, JSON.stringify(applyEdit(edits(), change), null, 1) + "\n");
      return effective(lexicon(), edits());
    },
    corrected(final, revised, now = new Date()) {
      const pairs = changedWords(final, revised);
      if (!pairs.length) return;
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      appendFileSync(files.corrections, pairs.map((p) => JSON.stringify({ at: now.toISOString().slice(0, 10), ...p }) + "\n").join(""), { mode: 0o600 });
    },
  };
}
