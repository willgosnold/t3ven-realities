// Quick reply in the operator's own words: the short messages they send from the glasses again and
// again, ranked by what they tend to say in the situation the thread is in. Pure; src/phone/phrases.ts
// keeps it on the device. docs/research/phrases.md says why history in T3 is not read.
import type { ThreadId, ThreadStatus } from "../t3/types.ts";

/** What the thread was doing when the operator wrote to it. */
export type Situation = "failed" | "finished" | "stopped" | "working";

/** The situation a thread in each status is in. */
export const SITUATION: Record<ThreadStatus, Situation> = {
  cancelled: "stopped",
  completed: "finished",
  failed: "failed",
  idle: "finished",
  interrupted: "stopped",
  preparing: "working",
  queued: "working",
  rolled_back: "finished",
  running: "working",
  starting: "working",
  waiting: "working",
};

/** One message the operator sent to a thread from the glasses, without the HUD suffix. */
export interface Sent {
  /** T3's message id, so a message counts once. */
  id: string;
  threadId: ThreadId;
  text: string;
  situation: Situation;
  at: string;
}

export interface Phrases {
  /** Off: nothing is kept, and Quick reply shows the defaults. */
  learning: boolean;
  /** The short messages kept, newest first, at most `KEPT`. Long ones are never kept. */
  sent: readonly Sent[];
  /** Keys of the phrases the operator removed on the phone. */
  removed: readonly string[];
}

/** A message sent in at least two threads, under its near-duplicate key. */
export interface Phrase {
  key: string;
  /** The way the operator writes it most. */
  text: string;
  count: number;
  /** When it was last sent. */
  last: string;
  /** Sends per situation. */
  by: Readonly<Partial<Record<Situation, number>>>;
}

export const NO_PHRASES: Phrases = { learning: true, sent: [], removed: [] };

/** The rows Quick reply falls back to while it knows too few of the operator's own. */
export const DEFAULT_REPLIES = ["Continue", "Run the tests", "Commit it", "Explain briefly", "Stop and summarize"];

export const QUICK_ROWS = 5;
const ROW_BYTES = 63;
const MAX_WORDS = 6;
const KEPT = 100;
/** Sends in one situation before a phrase ranks there by them. Fewer, and overall counts decide. */
const ENOUGH = 2;
/** A phrase must be sent in this many threads, so a name or a number that belongs to one thread is never a phrase. */
const THREADS = 2;

/** Words that do not change what a reply asks for: "commit", "commit it" and "Commit this" are one phrase. */
const FILLER: ReadonlySet<string> = new Set(["a", "and", "it", "just", "now", "ok", "okay", "please", "pls", "so", "that", "the", "then", "this"]);
/** Digits, paths, code and mentions belong to one thread. */
const SPECIFIC = /[\d/\\_`#@<>{}[\]=|~$*]|\w\.\w/;

/** The near-duplicate key: lowercase words without filler. */
export function phraseKey(text: string): string {
  const words = text.toLowerCase().match(/[a-z']+/g) ?? [];
  const kept = words.filter((w) => !FILLER.has(w));
  return (kept.length ? kept : words).join(" ");
}

/** Whether a message is short and plain enough to become a phrase. */
const short = (text: string): boolean =>
  text.length <= ROW_BYTES && text.split(" ").length <= MAX_WORDS && !SPECIFIC.test(text) && phraseKey(text) !== "";

/** Adds messages the operator sent, once each by id, keeping the newest short ones. */
export function remember(p: Phrases, sent: readonly Sent[]): Phrases {
  if (!p.learning) return p;
  const byId = new Map(p.sent.map((s) => [s.id, s]));
  for (const s of sent) if (short(s.text)) byId.set(s.id, s);
  const kept = [...byId.values()].sort((a, b) => b.at.localeCompare(a.at)).slice(0, KEPT);
  return { ...p, sent: kept };
}

/** The phrases learned so far, most sent first, then most recent. Removed ones and one-thread messages are not phrases. */
export function learned(p: Phrases): Phrase[] {
  if (!p.learning) return [];
  const groups = new Map<string, Sent[]>();
  for (const s of p.sent) groups.set(phraseKey(s.text), [...(groups.get(phraseKey(s.text)) ?? []), s]);
  const removed = new Set(p.removed);
  return [...groups]
    .filter(([key, sends]) => !removed.has(key) && new Set(sends.map((s) => s.threadId)).size >= THREADS)
    .map(([key, sends]) => ({ key, text: favourite(sends), count: sends.length, last: sends.map((s) => s.at).sort().at(-1)!, by: perSituation(sends) }))
    .sort((a, b) => b.count - a.count || b.last.localeCompare(a.last));
}

/** The variant sent most, the newest on a tie, with a capital first letter like the default rows. */
function favourite(sends: readonly Sent[]): string {
  const counts = new Map<string, number>();
  for (const s of sends) counts.set(s.text, (counts.get(s.text) ?? 0) + 1);
  const best = [...counts].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
  return best[0]!.toUpperCase() + best.slice(1);
}

function perSituation(sends: readonly Sent[]): Partial<Record<Situation, number>> {
  const by: Partial<Record<Situation, number>> = {};
  for (const s of sends) by[s.situation] = (by[s.situation] ?? 0) + 1;
  return by;
}

/**
 * Quick reply's rows after T3 Code's suggestion, if there is one: the operator's phrases for this
 * situation, then their other phrases by how often they send them, then the defaults. Near
 * duplicates of a row already shown, the suggestion included, are left out.
 */
export function replies(p: Phrases, situation: Situation, suggestion: string | null): string[] {
  const here = (x: Phrase) => ((x.by[situation] ?? 0) >= ENOUGH ? (x.by[situation] ?? 0) : 0);
  const ranked = learned(p).sort((a, b) => here(b) - here(a) || b.count - a.count || b.last.localeCompare(a.last));
  const seen = new Set(suggestion === null ? [] : [phraseKey(suggestion)]);
  const rows: string[] = [];
  for (const text of [...ranked.map((x) => x.text), ...DEFAULT_REPLIES]) {
    if (seen.size >= QUICK_ROWS) break;
    if (seen.has(phraseKey(text))) continue;
    seen.add(phraseKey(text));
    rows.push(text);
  }
  return rows;
}

/** The operator removed a phrase on the phone. It stays out until learning is turned off and on. */
export const removePhrase = (p: Phrases, key: string): Phrases => ({ ...p, removed: [...new Set([...p.removed, key])] });

/** Turning learning off forgets everything learned; turning it on starts afresh. */
export const setLearning = (p: Phrases, on: boolean): Phrases => (on === p.learning ? p : { ...NO_PHRASES, learning: on });
