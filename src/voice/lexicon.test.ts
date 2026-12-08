import { expect, test } from "bun:test";
import { applyEdit, decodeEdit, decodeLexicon, EAR_LIMITS, effective, forTake, NO_EDITS, T3_LIMITS, type Entry, type Lexicon } from "./lexicon.ts";
import { customWords } from "./vocabulary.ts";

const entry = (term: string, more: Partial<Entry> = {}): Entry => ({ term, aliases: [], sources: ["messages"], said: 1, lastSeen: null, heard: { right: 0, of: 5 }, corrected: 0, pinned: false, ...more });

const LEXICON: Lexicon = {
  builtAt: "2026-12-08T00:00:00.000Z",
  entries: [entry("Tailscale", { aliases: ["tail scale"] }), entry("kubelet", { aliases: ["cube lit", "kubelet's"] }), entry("Siobhan", { sources: ["people"], aliases: ["Shivon"] })],
};

test("a removed word stays removed when the miner writes it again", () => {
  const edits = applyEdit(NO_EDITS, { op: "remove", term: "kubelet" });
  const rebuilt: Lexicon = { builtAt: "2026-12-09T00:00:00.000Z", entries: [entry("Kubelet", { aliases: ["cube lit"] }), ...LEXICON.entries] };
  const shown = effective(rebuilt, edits);
  expect(shown.entries.map((e) => e.term)).toEqual(["Tailscale", "Siobhan"]);
  expect(shown.removed).toEqual(["kubelet"]);
  expect(effective(rebuilt, applyEdit(edits, { op: "restore", term: "kubelet" })).entries.map((e) => e.term)).toContain("kubelet");
});

test("added and pinned words come first and carry the operator's sounds-like spellings", () => {
  let edits = applyEdit(NO_EDITS, { op: "add", term: "Grafana", aliases: ["graph ana"] });
  edits = applyEdit(edits, { op: "pin", term: "Siobhan" });
  edits = applyEdit(edits, { op: "add", term: "Tailscale", aliases: ["tails kale"] });
  const shown = effective(LEXICON, edits);
  expect(shown.entries.map((e) => [e.term, e.pinned, e.sources[0]])).toEqual([
    ["Grafana", false, "added"],
    ["Tailscale", false, "added"],
    ["Siobhan", true, "people"],
    ["kubelet", false, "messages"],
  ]);
  expect(shown.entries[1]!.aliases).toEqual(["tails kale", "tail scale"]);
});

test("a take puts the operator's words first, then the session, then the lexicon", () => {
  const shown = effective(LEXICON, applyEdit(NO_EDITS, { op: "pin", term: "Siobhan" }));
  const words = forTake(["earClient.ts", "tailscale"], shown.entries, EAR_LIMITS);
  expect(words).toEqual([
    { term: "Siobhan", aliases: ["Shivon"] },
    { term: "earClient.ts", aliases: [] },
    { term: "tailscale", aliases: ["tail scale"] },
    { term: "kubelet", aliases: ["cube lit", "kubelet's"] },
  ]);
});

test("a busy session leaves half the room to the lexicon", () => {
  const session = Array.from({ length: 300 }, (_, i) => `file${i}.ts`);
  const lexicon = Array.from({ length: 300 }, (_, i) => entry(`word${i}`));
  const words = forTake(session, lexicon, EAR_LIMITS);
  expect(words).toHaveLength(200);
  expect(words.filter((w) => w.term.startsWith("file"))).toHaveLength(100);
  expect(forTake(session, [], EAR_LIMITS)).toHaveLength(200);
});

test("T3's limits: 100 terms of 50 characters, 8 aliases, every spelling unique", () => {
  const long = "x".repeat(51);
  const many = Array.from({ length: 10 }, (_, i) => `alias ${i}`);
  const lexicon = [entry("one", { aliases: [...many, long] }), entry(long), entry("two", { aliases: ["alias 0", "one"] }), ...Array.from({ length: 200 }, (_, i) => entry(`w${i}`))];
  const words = forTake([], lexicon, T3_LIMITS);
  expect(words).toHaveLength(100);
  expect(words[0]).toEqual({ term: "one", aliases: many.slice(0, 8) });
  expect(words[1]).toEqual({ term: "two", aliases: [] });
  const spellings = words.flatMap((w) => [w.term, ...w.aliases].map((s) => s.toLowerCase()));
  expect(new Set(spellings).size).toBe(spellings.length);
  expect(spellings.every((s) => s.length <= 50)).toBe(true);
});

test("customWords is vocabulary() with the lexicon beside it", () => {
  const words = customWords({ names: ["T-3PO"], branches: [], activity: ["You: ask Jarvis"] }, LEXICON.entries, EAR_LIMITS);
  expect(words.slice(0, 2).map((w) => w.term)).toEqual(["T-3PO", "Jarvis"]);
  expect(words.map((w) => w.term)).toContain("Tailscale");
});

test("edits and files from outside are decoded, never trusted", () => {
  expect(decodeEdit({ op: "add", term: " Grafana ", aliases: ["graph ana", 3, "grafana"] })).toEqual({ op: "add", term: "Grafana", aliases: ["graph ana"] });
  expect(decodeEdit({ op: "drop", term: "x" })).toBeNull();
  expect(decodeEdit({ op: "pin", term: "x".repeat(51) })).toBeNull();
  expect(decodeLexicon({ entries: [{ term: "ok", sources: ["people", "nope"] }, { term: 4 }, null] }).entries).toEqual([
    { term: "ok", aliases: [], sources: ["people"], said: 0, lastSeen: null, heard: null, corrected: 0, pinned: false },
  ]);
  expect(decodeLexicon("garbage")).toEqual({ builtAt: null, entries: [] });
});
