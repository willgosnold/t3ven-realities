import { expect, test } from "bun:test";
import type { Store } from "../config/session.ts";
import { DEFAULT_HARDWARE } from "../surface/profile.ts";
import { afterCheck, loadHardware, NO_CHECK, reportOf, saveHardware, summaryOf, type CheckRun } from "./hardware.ts";

const memory = (seed: Record<string, string> = {}): Store => {
  const data = new Map(Object.entries(seed));
  return { get: async (k) => data.get(k) ?? null, set: async (k, v) => void data.set(k, v) };
};

const run: CheckRun = {
  at: Date.UTC(2026, 11, 8, 9, 0),
  surface: "pocket",
  found: { hold: { value: true, how: "a hold arrived" }, release: { value: false, how: "no release within 3 s of the hold" } },
};

test("every answer starts pessimistic, and a change survives a launch", async () => {
  const store = memory();
  expect(await loadHardware(store)).toEqual(NO_CHECK);
  expect(Object.values(DEFAULT_HARDWARE).every((v) => v === false)).toBe(true);
  await saveHardware(store, { hardware: { ...DEFAULT_HARDWARE, levels: true }, last: null });
  expect((await loadHardware(store)).hardware.levels).toBe(true);
});

test("a check sets what it found and keeps the rest, and its run survives a launch", async () => {
  const store = memory();
  const after = afterCheck(run, { ...DEFAULT_HARDWARE, levels: true });
  expect(after.hardware).toEqual({ ...DEFAULT_HARDWARE, hold: true, release: false, levels: true });
  await saveHardware(store, after);
  expect(await loadHardware(store)).toEqual(after);
});

test("the phone sums the check up in one line and says when it ran on pocket", () => {
  expect(summaryOf(run)).toBe("Hold reaches the app: yes. Letting go arrives: no.");
  expect(reportOf(run).split("\n")[0]).toBe("First-day check, 2026-12-08 09:00 UTC, on pocket in a phone browser, so a simulation, not the glasses.");
});

test("a stored record that is not one reads as the defaults, field by field", async () => {
  const bad = memory({ "t3ven.hardware.v1": JSON.stringify({ hardware: { hold: "yes", levels: true }, last: { at: "x" } }) });
  expect(await loadHardware(bad)).toEqual({ hardware: { ...DEFAULT_HARDWARE, levels: true }, last: null });
  expect(await loadHardware(memory({ "t3ven.hardware.v1": "{" }))).toEqual(NO_CHECK);
});
