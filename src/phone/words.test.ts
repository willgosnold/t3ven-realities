import { expect, test } from "bun:test";
import type { Entry } from "../voice/lexicon.ts";
import { entryLine, lexiconUrl, soundsLike, wordsHtml } from "./words.ts";

const entry = (more: Partial<Entry> = {}): Entry => ({ term: "Siobhan", aliases: ["Shivon"], sources: ["people", "messages"], said: 4, lastSeen: null, heard: { right: 0, of: 5 }, corrected: 0, pinned: false, ...more });

test("each word says where it came from, how often it is said and how it fares", () => {
  expect(entryLine(entry())).toBe("From people and your messages, said 4 times, misheard every time");
  expect(entryLine(entry({ sources: ["added"], said: 0, heard: null }))).toBe("From you");
  expect(entryLine(entry({ said: 1, heard: { right: 2, of: 5 }, corrected: 1 }))).toBe("From people and your messages, said 1 time, misheard 3 of 5, corrected 1 time");
});

test("the words live beside the ear's socket, under the same name", () => {
  expect(lexiconUrl({ url: "wss://bob.example.ts.net/ear", secret: "s" })).toBe("https://bob.example.ts.net/ear/lexicon");
  expect(lexiconUrl({ url: "ws://127.0.0.1:8765/", secret: "s" })).toBe("http://127.0.0.1:8765/lexicon");
});

test("sounds-like spellings are split on commas, trimmed and kept once", () => {
  expect(soundsLike(" graph ana, graffana ,, graph ana")).toEqual(["graph ana", "graffana"]);
});

test("a word's spelling cannot break the page", () => {
  const html = wordsHtml({ kind: "ready", shown: { builtAt: null, entries: [entry({ term: "<b>x</b>", aliases: ['"y"'] })], removed: ["<i>"] } });
  expect(html).not.toContain("<b>x</b>");
  expect(html).not.toContain("<i>");
  expect(html).toContain("Restore");
});
