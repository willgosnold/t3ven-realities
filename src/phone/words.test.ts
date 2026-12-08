import { expect, test } from "bun:test";
import type { Entry } from "../voice/lexicon.ts";
import { countLine, entryLine, evidenceLine, lexiconUrl, recorderUrl, soundsLike, wordsHtml } from "./words.ts";

const entry = (more: Partial<Entry> = {}): Entry => ({ term: "Siobhan", aliases: ["Shivon"], sources: ["people", "messages"], said: 4, lastSeen: null, heard: { right: 0, of: 5 }, voice: null, corrected: 0, pinned: false, ...more });

test("each word says, as evidence, why the ear listens for it", () => {
  expect(entryLine(entry())).toBe("You wrote it in 4 messages, someone in your repositories");
  expect(entryLine(entry({ sources: ["added"], said: 0, heard: null }))).toBe("You added it");
  expect(entryLine(entry({ said: 1, corrected: 1, sources: ["corrections", "messages"] }))).toBe("You wrote it in 1 message, corrected to it 1 time");
  expect(entryLine(entry({ term: "Quillfort", sources: ["projects"], said: 0 }))).toBe("Your project");
  expect(entryLine(entry({ term: "frobnik", sources: ["branches", "t3"], said: 0 }))).toBe("One of your T3 words, from a branch name");
});

test("the page counts the words the operator uses and the names", () => {
  const entries = [entry(), entry({ term: "Grafana", sources: ["added"], said: 0 }), entry({ term: "Quillfort", sources: ["projects"], said: 0 })];
  expect(countLine(entries)).toBe("2 words you use, 1 name of your projects and people.");
  const html = wordsHtml({ kind: "ready", shown: { builtAt: null, entries, confirmed: [], removed: [] } });
  expect(html.indexOf("2 words you use")).toBeLessThan(html.indexOf("Siobhan"));
});

test("each word says whether its hearing is a fact from the operator's voice or a synthetic guess", () => {
  expect(evidenceLine(entry())).toBe("Guessed from synthetic voices: misheard every time");
  expect(evidenceLine(entry({ heard: { right: 2, of: 5 } }))).toBe("Guessed from synthetic voices: misheard 3 of 5");
  expect(evidenceLine(entry({ voice: { right: 3, of: 3, heard: [] } }))).toBe("Heard right in your voice 3 of 3");
  expect(evidenceLine(entry({ voice: { right: 1, of: 3, heard: ["Shiv on"] } }))).toBe("Heard as \u201cShiv on\u201d in your voice 2 of 3");
  expect(evidenceLine(entry({ heard: null }))).toBe("");
});

test("the page counts the guesses and links to the recorder's round of the operator's words", () => {
  const shown = { builtAt: null, entries: [entry(), entry({ term: "Grafana", sources: ["added"], heard: null }), entry({ term: "kubectl", voice: { right: 0, of: 1, heard: ["cube control"] } })], confirmed: [entry({ term: "Redis", voice: { right: 2, of: 2, heard: [] } })], removed: [] };
  const html = wordsHtml({ kind: "ready", shown }, recorderUrl({ url: "wss://bob.example.ts.net/ear", secret: "s" }));
  expect(html).toContain("1 word is still only guessed from synthetic voices.");
  expect(html).toContain(`href="https://bob.example.ts.net/ear/record?round=words"`);
  expect(html).toContain("Heard right in your voice 2 of 2");
});

test("the words live beside the ear's socket, under the same name", () => {
  expect(lexiconUrl({ url: "wss://bob.example.ts.net/ear", secret: "s" })).toBe("https://bob.example.ts.net/ear/lexicon");
  expect(lexiconUrl({ url: "ws://127.0.0.1:8765/", secret: "s" })).toBe("http://127.0.0.1:8765/lexicon");
});

test("sounds-like spellings are split on commas, trimmed and kept once", () => {
  expect(soundsLike(" graph ana, graffana ,, graph ana")).toEqual(["graph ana", "graffana"]);
});

test("a word's spelling cannot break the page", () => {
  const html = wordsHtml({ kind: "ready", shown: { builtAt: null, entries: [entry({ term: "<b>x</b>", aliases: ['"y"'] })], confirmed: [entry({ term: "<u>z</u>", voice: { right: 1, of: 1, heard: [] } })], removed: ["<i>"] } });
  expect(html).not.toContain("<u>z</u>");
  expect(html).not.toContain("<b>x</b>");
  expect(html).not.toContain("<i>");
  expect(html).toContain("Restore");
});
