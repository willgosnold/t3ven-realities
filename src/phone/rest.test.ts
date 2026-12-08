import { expect, test } from "bun:test";
import type { Store } from "../config/session.ts";
import { loadRest, restLabel, saveRest } from "./rest.ts";

const memory = (seed: Record<string, string> = {}): Store => {
  const data = new Map(Object.entries(seed));
  return { get: async (k) => data.get(k) ?? null, set: async (k, v) => void data.set(k, v) };
};

test("rest after 30 s with the count lit, until the operator picks otherwise, and the pick survives a launch", async () => {
  const store = memory();
  expect(await loadRest(store)).toEqual({ afterMs: 30_000, count: true });
  await saveRest(store, { afterMs: null, count: false });
  expect(await loadRest(store)).toEqual({ afterMs: null, count: false });
});

test("a stored value that is not one of the choices, or not JSON, reads as the default", async () => {
  expect(await loadRest(memory({ "t3ven.rest.v1": JSON.stringify({ afterMs: 7, count: "yes" }) }))).toEqual({ afterMs: 30_000, count: true });
  expect(await loadRest(memory({ "t3ven.rest.v1": "{" }))).toEqual({ afterMs: 30_000, count: true });
});

test("the choices read as the phone shows them", () => {
  expect([10_000, 30_000, 60_000, 300_000, null].map(restLabel)).toEqual(["10 s", "30 s", "1 min", "5 min", "Never"]);
});
