// The lexicon's files beside the ear's data, owner-only. One writer each, so no two ever write
// the same file: the miner writes lexicon.json and lexicon-sentences.json (the operator's own
// sentences, for the recorder's round), the Words page writes lexicon-edits.json through the
// ear, the ear appends what its corrections changed to corrections.jsonl, and it keeps what the
// recogniser wrote for each of the operator's recordings in voice.json (ear/learn.ts). The ear
// reads them again whenever they change on disk.
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { applyEdit, decodeEdits, decodeLexicon, effective, EMPTY, guessed, NO_EDITS, type Edit, type Edits, type Learned, type Lexicon, type Shown } from "../src/voice/lexicon.ts";
import type { English } from "./english.ts";
import { squash } from "./hints.ts";
import { learn, mentions, type Mention, type Recording } from "./learn.ts";

export const lexiconFiles = (dir: string) => ({
  lexicon: join(dir, "lexicon.json"),
  edits: join(dir, "lexicon-edits.json"),
  corrections: join(dir, "corrections.jsonl"),
  voice: join(dir, "voice.json"),
  sentences: join(dir, "lexicon-sentences.json"),
});

/** What the recogniser wrote, with no hints, for each of the operator's recordings, by name. */
interface VoiceFile {
  readonly recordings: Readonly<Record<string, Recording & { readonly engine: string }>>;
}

const NO_VOICE: VoiceFile = { recordings: {} };

function decodeVoice(v: unknown): VoiceFile {
  const all = ((v && typeof v === "object" ? (v as Record<string, unknown>).recordings : null) ?? {}) as Record<string, unknown>;
  const recordings: Record<string, Recording & { engine: string }> = {};
  for (const [name, r] of Object.entries(all)) {
    const o = (r && typeof r === "object" ? r : {}) as Record<string, unknown>;
    if (typeof o.text === "string" && typeof o.heard === "string" && typeof o.engine === "string") recordings[name] = { text: o.text, heard: o.heard, engine: o.engine };
  }
  return { recordings };
}

function decodeSentences(v: unknown): Map<string, string> {
  const all = ((v && typeof v === "object" ? (v as Record<string, unknown>).sentences : null) ?? {}) as Record<string, unknown>;
  return new Map(Object.entries(all).filter((kv): kv is [string, string] => typeof kv[1] === "string" && kv[1].length < 300));
}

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

/** What one recording taught: its mentions of the operator's words, and how many still hold a slot on a guess. */
export interface Lesson {
  readonly mentions: readonly Mention[];
  readonly guessed: number;
}

export interface LexiconStore {
  /** The lexicon as the operator left it and as their voice says. */
  shown(): Shown;
  /** One sentence of the operator's own for each word they wrote, by `keyOf` the word. */
  sentences(): ReadonlyMap<string, string>;
  /** Applies one change from the Words page and returns the result. */
  edit(edit: Edit): Shown;
  /** Notes the words a correction changed. */
  corrected(final: string, revised: string, now?: Date): void;
  /** Whether a recording's transcript from the running engine is already kept. */
  knows(name: string): boolean;
  /** Keeps what the recogniser wrote for a recording, and says what it taught. */
  heard(name: string, text: string, heard: string): Lesson;
}

export interface LexiconStoreOptions {
  /** The engine whose transcripts count: the one the ear runs. */
  engine?: string;
  /** Decides which of the voice's mishearings are safe to snap. Without it none is. */
  english?: English | null;
}

export function lexiconStore(dir: string, { engine = "parakeet", english = null }: LexiconStoreOptions = {}): LexiconStore {
  const files = lexiconFiles(dir);
  const lexicon = cached<Lexicon>(files.lexicon, decodeLexicon, EMPTY);
  const edits = cached<Edits>(files.edits, decodeEdits, NO_EDITS);
  const voice = cached<VoiceFile>(files.voice, decodeVoice, NO_VOICE);
  const sentences = cached<ReadonlyMap<string, string>>(files.sentences, decodeSentences, new Map());
  const terms = (l: Lexicon, e: Edits) => [...l.entries, ...l.fine, ...e.added].map((w) => w.term);
  // Worked out again only when one of the three files changed: every take reads it.
  let memo: { l: Lexicon; e: Edits; v: VoiceFile; shown: Shown } | null = null;
  const shown = (): Shown => {
    const [l, e, v] = [lexicon(), edits(), voice()];
    if (memo?.l !== l || memo.e !== e || memo.v !== v) {
      const mine = Object.values(v.recordings).filter((r) => r.engine === engine);
      const learned: Map<string, Learned> = learn(mine, terms(l, e), english);
      memo = { l, e, v, shown: effective(l, e, learned) };
    }
    return memo.shown;
  };
  return {
    shown,
    sentences,
    edit(change) {
      writePrivate(files.edits, JSON.stringify(applyEdit(edits(), change), null, 1) + "\n");
      return shown();
    },
    knows: (name) => voice().recordings[name]?.engine === engine,
    heard(name, text, heard) {
      // Read whole from disk, not the cache: two recordings may land within one tick of the clock.
      let kept: VoiceFile = NO_VOICE;
      try {
        kept = decodeVoice(JSON.parse(readFileSync(files.voice, "utf8")));
      } catch {}
      const recordings = { ...kept.recordings, [name]: { text, heard, engine } };
      writePrivate(files.voice, JSON.stringify({ recordings }, null, 1) + "\n");
      return { mentions: mentions({ text, heard }, terms(lexicon(), edits())), guessed: guessed(shown().entries) };
    },
    corrected(final, revised, now = new Date()) {
      const pairs = changedWords(final, revised);
      if (!pairs.length) return;
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      appendFileSync(files.corrections, pairs.map((p) => JSON.stringify({ at: now.toISOString().slice(0, 10), ...p }) + "\n").join(""), { mode: 0o600 });
    },
  };
}
