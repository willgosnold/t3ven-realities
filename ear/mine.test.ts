import { expect, test } from "bun:test";
import { parseEnglish } from "./english.ts";
import { build, candidates, goodAlias, heardAs, isCandidate, ownSentences, probeOrder, sayOf, type World } from "./mine.ts";

// A stand-in for the frequency list, most common first: a few little words, then filler, then everyday words past the top 100.
const ENGLISH = parseEnglish(["the", "to", "my", "when", ...Array.from({ length: 120 }, (_, i) => `filler${i}`), "tail", "scale", "check", "deploy", "graph", "will", "files", "bounce"].join("\n"));
const NOW = new Date("2026-12-08T00:00:00.000Z");
const EMPTY: World = { messages: [], people: [], projects: [], branches: [], dependencies: [], machines: [], t3: [], corrections: [] };

test("a candidate is a word a recogniser may not know: jargon, a name, an identifier or an acronym", () => {
  for (const w of ["Tailscale", "kubelet", "Siobhan", "earClient.ts", "MAX_HINTS", "t3ven-realities", "OIDC", "gRPC"]) expect([w, isCandidate(w, ENGLISH)]).toEqual([w, true]);
  for (const w of ["the", "When", "deploy", "files", "a1b2c3d4e5", "v1.2.3", "src/voice", "ok"]) expect([w, isCandidate(w, ENGLISH)]).toEqual([w, false]);
});

test("a voice is told to say a term the way it is said", () => {
  expect(sayOf("earClient.ts")).toBe("ear Client dot ts");
  expect(sayOf("t3ven-realities")).toBe("t3ven realities");
  expect(sayOf("OIDC")).toBe("O I D C");
  expect(sayOf("Siobhan")).toBe("Siobhan");
});

test("the word comes back out of its carrier sentence, or not at all when the carrier is garbled", () => {
  expect(heardAs("please look at", "before lunch", "Please look at tail scale before lunch.")).toBe("tail scale");
  expect(heardAs("can you check", "for me today", "Can you check Kubelet for me today?")).toBe("Kubelet");
  expect(heardAs("please look at", "before lunch", "Please look at before lunch.")).toBeNull();
  expect(heardAs("please look at", "before lunch", "Lease look at Tailscale for lunch.")).toBeNull();
});

test("one plain word is never an alias, or every 'when' would become Qwen", () => {
  expect(goodAlias("when", "Qwen", ENGLISH)).toBe(false);
  expect(goodAlias("tail scale", "Tailscale", ENGLISH, 2)).toBe(true);
  expect(goodAlias("tail scale", "Tailscale", ENGLISH, 1)).toBe(false); // everyday words need to come back twice
  expect(goodAlias("to bounce", "debounce", ENGLISH, 3)).toBe(false); // starts on a little word: everyday speech
  expect(goodAlias("graph ana", "Grafana", ENGLISH, 1)).toBe(true);
  expect(goodAlias("my client.ts", "earClient.ts", ENGLISH, 1)).toBe(true); // a little word beside one no one says every day
  expect(goodAlias("Shivon", "Siobhan", ENGLISH)).toBe(true);
  expect(goodAlias("Tailscale", "Tailscale", ENGLISH)).toBe(false);
  expect(goodAlias("tailscale.", "Tailscale", ENGLISH)).toBe(false);
  expect(goodAlias("ear client dot ts", "earClient.ts", ENGLISH)).toBe(true); // T3's engine has no snapping of its own
});

test("messages give a word only when it comes up in two of them; people, projects and T3 always do", () => {
  const world: World = {
    ...EMPTY,
    messages: [
      { text: "check the kubelet logs", at: "2026-12-01T00:00:00Z" },
      { text: "the kubelet restarted, and a typo: kubeltt", at: "2026-12-05T00:00:00Z" },
      { text: "ask Siobhan Murphy about it", at: "2026-11-01T00:00:00Z" },
    ],
    people: [{ text: "Siobhan Murphy", at: "2026-10-01T00:00:00Z" }, { text: "dependabot[bot]", at: null }],
    projects: [{ text: "Grafana", at: null }, { text: "deploy", at: null }],
    t3: [{ term: "pnpm", aliases: ["p n p m"] }],
  };
  const cs = candidates(world, ENGLISH);
  expect(cs.map((c) => [c.term, c.sources, c.said]).sort()).toEqual([
    ["Grafana", ["projects"], 0],
    ["Siobhan Murphy", ["people"], 1],
    ["Siobhan", ["people"], 1],
    ["kubelet", ["messages"], 2],
    ["pnpm", ["t3"], 0],
  ]);
  expect(cs.find((c) => c.term === "kubelet")!.lastSeen).toBe("2026-12-05T00:00:00Z");
});

test("words heard right every time get no slot; real corrections outrank synthetic misses", () => {
  const world: World = {
    ...EMPTY,
    messages: [1, 2, 3, 4].map((d) => ({ text: "Grafana and kubelet and Postgres", at: `2026-12-0${d}T00:00:00Z` })),
    corrections: [{ heard: "Shivon", wrote: "Siobhan", at: "2026-12-07" }, { heard: "Shivon", wrote: "Siobhan", at: "2026-12-08" }, { heard: "graph ana", wrote: "Grafana", at: "2026-12-07" }],
    t3: [{ term: "pnpm", aliases: [] }],
  };
  const cs = candidates(world, ENGLISH);
  const heard = new Map([
    ["Grafana", ["Grafana", "Grafana", "Grafana", "Grafana", "Grafana"]],
    ["kubelet", ["cube lit", "cube lit", "kubelet", null, "when"]],
    ["Postgres", ["Postgres", "Postgres", "Postgres", "Postgres", "Postgres"]],
  ]);
  const lexicon = build(cs, heard, ENGLISH, NOW);
  expect(lexicon.entries.map((e) => [e.term, e.aliases])).toEqual([
    ["pnpm", []],
    ["Siobhan", ["Shivon"]],
    ["Grafana", ["graph ana"]],
    ["kubelet", ["cube lit"]],
  ]);
  expect(lexicon.entries.find((e) => e.term === "kubelet")!.heard).toEqual({ right: 1, of: 5 });
});

test("a branch, a dependency or a machine alone earns no slot and no probe; a word the operator also wrote earns one, and names rank below it", () => {
  const world: World = {
    ...EMPTY,
    messages: [{ text: "the zorblat check", at: "2026-12-01T00:00:00Z" }, { text: "check the zorblat", at: "2026-12-02T00:00:00Z" }],
    projects: [{ text: "Quillfort", at: null }],
    branches: [{ text: "Zorblat", at: null }, { text: "frobnik", at: null }],
    dependencies: [{ text: "plinkdep", at: null }],
    machines: [{ text: "quuxhost", at: null }],
  };
  const cs = candidates(world, ENGLISH);
  expect(cs.map((c) => [c.term, c.sources]).sort()).toEqual([
    ["Quillfort", ["projects"]],
    ["frobnik", ["branches"]],
    ["plinkdep", ["dependencies"]],
    ["quuxhost", ["machines"]],
    ["zorblat", ["messages", "branches"]],
  ]);
  expect(probeOrder(cs).map((c) => c.term)).toEqual(["zorblat", "Quillfort"]);
  const wrong = (w: string) => [`${w} x`, `${w} x`, `${w} x`, `${w} x`, `${w} x`];
  const lexicon = build(cs, new Map(cs.map((c) => [c.say, wrong(c.say)])), ENGLISH, NOW);
  expect(lexicon.entries.map((e) => e.term)).toEqual(["zorblat", "Quillfort"]);
  expect(lexicon.fine.map((e) => e.term).sort()).toEqual(["frobnik", "plinkdep", "quuxhost"]);
});

test("a word's round sentence is one of the operator's own that reads aloud as written, the newest first", () => {
  const at = (d: number) => `2026-12-${String(d).padStart(2, "0")}T00:00:00Z`;
  const refused = [
    "Run `zorblat --fix` on the whole repo before lunch please.",
    "Open the zorblat loader in src/zorblat/main.ts before lunch today.",
    "See www.example.com for the zorblat docs before lunch today.",
    "The zorblat change in 3f9a2c1d broke the build again this morning.",
    "Restart zorblat now.",
    `The zorblat ${"cache and the ".repeat(10)}end.`,
    `Can the zorblat ${"extraordinarily ".repeat(18)}work?`,
    "```\nzorblat warms the cache for every one of the threads here\n```",
  ];
  const messages = refused.map((text, i) => ({ text, at: at(20 + i) }));
  expect(ownSentences(messages, ["zorblat"])).toEqual(new Map());

  const own = [
    { text: "Can you warm the zorblat cache before the demo tomorrow?", at: at(1) },
    { text: "Thanks. Then ask the zorblat team to look at the flaky test again. Cheers!", at: at(2) },
    { text: "- let Quillfort and zorblat share one config file please", at: at(3) },
  ];
  expect(ownSentences([...messages, ...own.slice(0, 2)], ["zorblat", "Zorblat team", "frobnik"])).toEqual(
    new Map([
      ["zorblat", "Then ask the zorblat team to look at the flaky test again."],
      ["zorblat team", "Then ask the zorblat team to look at the flaky test again."],
    ]),
  );
  expect(ownSentences(own, ["Quillfort"]).get("quillfort")).toBe("let Quillfort and zorblat share one config file please");
});
