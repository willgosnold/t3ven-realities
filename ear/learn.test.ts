import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { effective, NO_EDITS, type Entry } from "../src/voice/lexicon.ts";
import { parseEnglish } from "./english.ts";
import { learn, learnCorpus, mentions } from "./learn.ts";
import { lexiconStore } from "./lexicon.ts";
import { kindOf, roundOf, roundWords } from "./round.ts";

test("a mention counts where the words either side came back right, and is the span between them", () => {
  expect(mentions({ text: "Ask Xiomara to check the certs.", heard: "Ask CEO Mara to check the certs." }, ["Xiomara"])).toEqual([{ term: "Xiomara", span: "CEO Mara", right: false }]);
  expect(mentions({ text: "Ask Xiomara to check.", heard: "Ask xiomara to check" }, ["Xiomara"])).toEqual([{ term: "Xiomara", span: "xiomara", right: true }]);
  // Both neighbours wrong: what belongs to the word cannot be told, unless the word came back whole.
  expect(mentions({ text: "Tell Xiomara about it.", heard: "Sell CEO Mara a boat" }, ["Xiomara"])).toEqual([]);
  expect(mentions({ text: "Tell Xiomara about it.", heard: "Sell Xiomara a boat" }, ["Xiomara"])).toEqual([{ term: "Xiomara", span: "Xiomara", right: true }]);
});

test("the voice's evidence counts every mention, and only spellings safe to snap become aliases", () => {
  const english = parseEnglish("the\nis\nred\nto\n");
  const recordings = [
    { text: "Check Redis to be sure.", heard: "Check red is to be sure." },
    { text: "Restart Redis now.", heard: "Restart Redis now." },
    { text: "Ask Xiomara today.", heard: "Ask CEO Mara today." },
  ];
  const facts = learn(recordings, ["Redis", "Xiomara", "never said"], english);
  expect([...facts.keys()]).toEqual(["redis", "xiomara"]);
  expect(facts.get("redis")).toEqual({ voice: { right: 1, of: 2, heard: ["red is"] }, aliases: [] });
  expect(facts.get("xiomara")).toEqual({ voice: { right: 0, of: 1, heard: ["CEO Mara"] }, aliases: ["CEO Mara"] });
  expect(learn(recordings, ["Xiomara"], null).get("xiomara")!.aliases).toEqual([]);
});

test("the corpus teaches once: a later start decodes nothing it already heard", async () => {
  const corpus = mkdtempSync(join(tmpdir(), "ear-corpus-"));
  const dir = mkdtempSync(join(tmpdir(), "ear-lexicon-"));
  const wav = new Uint8Array(44 + 3200);
  new TextEncoder().encodeInto("RIFF", wav);
  new TextEncoder().encodeInto("WAVEfmt ", wav.subarray(8));
  new DataView(wav.buffer).setUint32(16, 16, true);
  new DataView(wav.buffer).setUint16(20, 1, true);
  new DataView(wav.buffer).setUint16(22, 1, true);
  new DataView(wav.buffer).setUint32(24, 16000, true);
  new DataView(wav.buffer).setUint16(34, 16, true);
  new TextEncoder().encodeInto("data", wav.subarray(36));
  new DataView(wav.buffer).setUint32(40, 3200, true);
  for (const name of ["1-a", "2-b"]) {
    writeFileSync(join(corpus, `${name}.json`), JSON.stringify({ text: "Ask Xiomara today." }));
    writeFileSync(join(corpus, `${name}.wav`), wav);
  }
  writeFileSync(join(dir, "lexicon.json"), JSON.stringify({ entries: [{ term: "Xiomara", aliases: ["C Omara"], sources: ["people"], heard: { right: 0, of: 5 } }] }));
  const store = lexiconStore(dir);
  let decodes = 0;
  const decode = async () => (decodes++, "Ask Xiomara today.");
  expect(await learnCorpus(corpus, store, decode)).toBe(2);
  expect(await learnCorpus(corpus, lexiconStore(dir), decode)).toBe(0);
  expect(decodes).toBe(2);
  expect(store.shown().confirmed.map((e) => [e.term, e.voice?.right, e.voice?.of])).toEqual([["Xiomara", 2, 2]]);
  // Another engine's transcripts do not count for this one.
  expect(lexiconStore(dir, { engine: "parakeet-unified" }).knows("1-a")).toBe(false);
  rmSync(corpus, { recursive: true });
  rmSync(dir, { recursive: true });
});

const entry = (term: string, sources: Entry["sources"] = ["messages"], voice: Entry["voice"] = null, said = 1): Entry => ({ term, aliases: [], sources, said, lastSeen: null, heard: { right: 0, of: 5 }, voice, corrected: 0, pinned: false });

test("a round covers the words by rank, the unheard first, with sentences that suit each kind of word", () => {
  expect(["Siobhan", "earClient.ts", "silenceMs", "kubectl"].map((t) => kindOf(entry(t, t === "Siobhan" ? ["people"] : ["messages"])))).toEqual(["person", "file", "identifier", "tool"]);
  const shown = effective(
    { builtAt: null, fine: [], entries: [entry("kubectl", ["messages"], { right: 0, of: 1, heard: [] }), entry("Siobhan", ["people"]), entry("earClient.ts"), entry("silenceMs"), entry("Grzegorz", ["people"])] },
    NO_EDITS,
  );
  const round = roundOf(shown, new Map(), 3);
  expect(round.map((s) => s.terms)).toEqual([["Siobhan", "earClient.ts"], ["silenceMs", "Grzegorz"], ["kubectl"]]);
  expect(round.map((s) => s.text)).toEqual([
    "Ask Siobhan to review it, then open earClient.ts and read the top.",
    "Can you rename silenceMs everywhere and tell Grzegorz the deploy is done?",
    "Can you look at kubectl again?",
  ]);
  expect(roundOf(shown, new Map(), 1).flatMap((s) => s.terms)).toEqual(["Siobhan", "earClient.ts"]);
});

test("a word inside a longer name is a mention too, keeps the recogniser's own marks, and owns no 's", () => {
  expect(mentions({ text: "Pin sherpa-onnx-node in package.json.", heard: "Pin Sherpa Onyx node in package.json." }, ["sherpa-onnx", "package.json"])).toEqual([
    { term: "sherpa-onnx", span: "Sherpa Onyx", right: false },
    { term: "package.json", span: "package.json", right: true },
  ]);
  expect(mentions({ text: "Ask Xiomara's team.", heard: "Ask Xiomara's team." }, ["Xiomara"])).toEqual([{ term: "Xiomara", span: "Xiomara", right: true }]);
});

const voice = (right: number, of: number): Entry["voice"] => ({ right, of, heard: [] });

test("a round asks only for the operator's own words and names that their voice has not yet got right, their words first", () => {
  const shown = effective(
    {
      builtAt: null,
      fine: [],
      entries: [
        entry("Quillfort", ["projects"], null, 0),
        entry("zorblat", ["messages"], voice(0, 2)),
        entry("frobnik", ["branches"], null, 0),
        entry("plinkdep", ["messages"], voice(1, 3)),
        entry("snorkel", ["messages"]),
        entry("Mirabeth", ["people"], null, 0),
        entry("wibblet", ["branches"], voice(0, 1), 0),
        { ...entry("gronk", ["corrections"], null, 0), corrected: 1 },
        entry("Fenwick", ["t3"], null, 0),
      ],
    },
    NO_EDITS,
  );
  // wibblet's only evidence is the voice, gronk's a correction: they keep a slot, and are not read again.
  expect(shown.entries.map((e) => e.term)).toEqual(expect.arrayContaining(["wibblet", "gronk"]));
  expect(roundWords(shown).map((e) => e.term)).toEqual(["Fenwick", "snorkel", "zorblat", "Quillfort", "Mirabeth"]);
});

test("a word the operator wrote is read in their own sentence, which covers the round's other words it says; the rest share a template", () => {
  const shown = effective({ builtAt: null, fine: [], entries: [entry("zorblat"), entry("snorkel"), entry("Quillfort", ["projects"], null, 0), entry("frobnik")] }, NO_EDITS);
  const own = new Map([
    ["zorblat", "Can you move the zorblat checks into Quillfort before Friday?"],
    ["frobnik", "A sentence from a build of the lexicon that no longer says it."],
  ]);
  const round = roundOf(shown, own);
  expect(round.map((s) => [s.text, s.terms])).toEqual([
    ["Can you move the zorblat checks into Quillfort before Friday?", ["zorblat", "Quillfort"]],
    ["Can you look at snorkel again and update frobnik to the latest?", ["snorkel", "frobnik"]],
  ]);
});

test("with no word left to hear, the round is empty and never padded", () => {
  const shown = effective(
    { builtAt: null, fine: [], entries: [entry("zorblat", ["messages"], voice(2, 2)), entry("frobnik", ["branches"], null, 0), entry("plinkdep", ["dependencies"], null, 0)] },
    NO_EDITS,
  );
  expect(roundOf(shown, new Map([["zorblat", "Can you warm the zorblat cache before the demo tomorrow?"]]))).toEqual([]);
});
