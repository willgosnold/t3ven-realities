import { expect, test } from "bun:test";
import { parseEnglish } from "./english.ts";
import { build, candidates, goodAlias, heardAs, isCandidate, sayOf, type World } from "./mine.ts";

// A stand-in for the frequency list, most common first: a few little words, then filler, then everyday words past the top 100.
const ENGLISH = parseEnglish(["the", "to", "my", "when", ...Array.from({ length: 120 }, (_, i) => `filler${i}`), "tail", "scale", "check", "deploy", "graph", "will", "files", "bounce"].join("\n"));
const NOW = new Date("2026-12-08T00:00:00.000Z");
const EMPTY: World = { messages: [], people: [], projects: [], t3: [], corrections: [] };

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
