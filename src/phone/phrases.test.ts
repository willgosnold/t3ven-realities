import { describe, expect, test } from "bun:test";
import type { Store } from "../config/session.ts";
import { learned, NO_PHRASES, type Phrases, type Sent } from "../hud/phrases.ts";
import { decodePhrases, openPhraseBook } from "./phrases.ts";

const memory = (): Store => {
  const data = new Map<string, string>();
  return { get: async (k) => data.get(k) ?? null, set: async (k, v) => void data.set(k, v) };
};

let n = 0;
const sent = (text: string, threadId: string): Sent => ({ id: `m${++n}`, threadId, text, situation: "failed", at: new Date(Date.UTC(2026, 11, 8) + n * 1000).toISOString() });

describe("the phrase book", () => {
  test("a message sent from the glasses to two threads becomes a phrase, and the HUD hears of it", async () => {
    const seen: Phrases[] = [];
    const book = await openPhraseBook(memory(), (p) => seen.push(p));
    book.learn(sent("show me the error", "a"));
    expect(learned(book.current())).toEqual([]);
    book.learn(sent("show me the error", "b"));
    expect(learned(book.current()).map((x) => x.text)).toEqual(["Show me the error"]);
    expect(seen.at(-1)).toBe(book.current());
  });

  test("keeps what it learned across a cold start", async () => {
    const store = memory();
    const first = await openPhraseBook(store, () => {});
    first.learn(sent("keep it small", "a"));
    first.learn(sent("keep it small", "b"));
    await new Promise((r) => setTimeout(r, 0));
    const again = await openPhraseBook(store, () => {});
    expect(learned(again.current()).map((x) => x.text)).toEqual(["Keep it small"]);
  });

  test("a removed phrase stays out; off forgets and learns nothing", async () => {
    const book = await openPhraseBook(memory(), () => {});
    book.learn(sent("push it", "a"));
    book.learn(sent("push it", "b"));
    book.remove("push");
    expect(learned(book.current())).toEqual([]);
    book.setLearning(false);
    book.learn(sent("try again", "a"));
    book.learn(sent("try again", "b"));
    expect(book.current()).toEqual({ ...NO_PHRASES, learning: false });
  });
});

test("a stored value that is not phrases reads as none", () => {
  expect(decodePhrases(null)).toEqual(NO_PHRASES);
  expect(decodePhrases("{oops")).toEqual(NO_PHRASES);
  expect(decodePhrases(JSON.stringify({ learning: true, sent: [{ id: 1 }, "x"], removed: [3, "push"] }))).toEqual({ ...NO_PHRASES, removed: ["push"] });
});
