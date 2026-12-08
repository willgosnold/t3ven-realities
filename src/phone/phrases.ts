// The operator's phrases on the device: learned from every message the glasses send to a thread,
// and kept in the app's store across cold starts.
import type { Store } from "../config/session.ts";
import { NO_PHRASES, remember, removePhrase, setLearning, SITUATION, type Phrases, type Sent } from "../hud/phrases.ts";

const KEY = "t3ven.phrases.v1";

export interface PhraseBook {
  current(): Phrases;
  /** A message the glasses sent to a thread. */
  learn(sent: Sent): void;
  remove(key: string): void;
  setLearning(on: boolean): void;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isSent = (v: unknown): v is Sent =>
  isObj(v) &&
  ["id", "threadId", "text", "at"].every((k) => typeof v[k] === "string") &&
  Object.values(SITUATION).includes(v.situation as Sent["situation"]);

/** The stored phrases, or none when nothing valid is stored. */
export function decodePhrases(raw: string | null): Phrases {
  try {
    const v: unknown = JSON.parse(raw ?? "null");
    if (!isObj(v)) return NO_PHRASES;
    return {
      learning: v.learning !== false,
      sent: Array.isArray(v.sent) ? v.sent.filter(isSent) : [],
      removed: Array.isArray(v.removed) ? v.removed.filter((k): k is string => typeof k === "string") : [],
    };
  } catch {
    return NO_PHRASES;
  }
}

export async function openPhraseBook(store: Store, onChange: (phrases: Phrases) => void): Promise<PhraseBook> {
  let phrases = decodePhrases(await store.get(KEY).catch(() => null));
  const set = (next: Phrases) => {
    if (next === phrases) return;
    phrases = next;
    onChange(phrases);
    store.set(KEY, JSON.stringify(phrases)).catch((e) => console.warn(`[t3ven] could not store the phrases: ${e}`));
  };
  onChange(phrases);
  return {
    current: () => phrases,
    learn: (sent) => set(remember(phrases, [sent])),
    remove: (key) => set(removePhrase(phrases, key)),
    setLearning: (on) => set(setLearning(phrases, on)),
  };
}
