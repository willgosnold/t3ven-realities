import { expect, test } from "bun:test";
import type { Store } from "../config/session.ts";
import { G2, POCKET } from "../surface/profile.ts";
import { afterCheck, hardwareKey, loadHardware, reportOf, saveHardware, summaryOf, unchecked, type CheckRun } from "./hardware.ts";

const memory = (seed: Record<string, string> = {}): Store => {
  const data = new Map(Object.entries(seed));
  return { get: async (k) => data.get(k) ?? null, set: async (k, v) => void data.set(k, v) };
};

const run: CheckRun = {
  at: Date.UTC(2026, 11, 8, 9, 0),
  surface: "pocket",
  found: { hold: { value: true, how: "a hold arrived" }, release: { value: false, how: "no release within 3 s of the hold" } },
};

test("each surface starts with its own profile's answers: the G2 pessimistic where a wrong guess costs, pocket all true", async () => {
  expect(await loadHardware(memory(), "glasses", G2.hardware)).toEqual(unchecked(G2.hardware));
  expect(G2.hardware).toEqual({ glyphs: false, hold: true, levels: false, openMic: false, rebuild: false, release: true, swipeNext: true, swipeSteps: false, update: false });
  expect(await loadHardware(memory(), "pocket", POCKET.hardware)).toEqual(unchecked(POCKET.hardware));
});

test("a check on one surface never sets the other's switches", async () => {
  const store = memory();
  await saveHardware(store, "pocket", afterCheck(run, POCKET.hardware));
  expect((await loadHardware(store, "pocket", POCKET.hardware)).hardware.release).toBe(false);
  expect(await loadHardware(store, "glasses", G2.hardware)).toEqual(unchecked(G2.hardware));
  expect(hardwareKey("glasses")).not.toBe(hardwareKey("pocket"));
});

test("a check sets what it found and keeps the rest, and its run survives a launch", async () => {
  const store = memory();
  const after = afterCheck(run, { ...G2.hardware, levels: true });
  expect(after.hardware).toEqual({ ...G2.hardware, hold: true, release: false, levels: true });
  await saveHardware(store, "glasses", after);
  expect(await loadHardware(store, "glasses", G2.hardware)).toEqual(after);
});

test("the phone sums the check up in one line and says when it ran on pocket", () => {
  expect(summaryOf(run)).toBe("Hold reaches the app: yes. Letting go arrives: no.");
  expect(reportOf(run).split("\n")[0]).toBe("First-day check, 2026-12-08 09:00 UTC, on pocket in a phone browser, so a simulation, not the glasses.");
});

test("a stored record that is not one reads as the surface's own answers, field by field", async () => {
  const key = hardwareKey("glasses");
  const bad = memory({ [key]: JSON.stringify({ hardware: { hold: "yes", levels: true }, last: { at: "x" } }) });
  expect(await loadHardware(bad, "glasses", G2.hardware)).toEqual({ hardware: { ...G2.hardware, levels: true }, last: null });
  expect(await loadHardware(memory({ [key]: "{" }), "glasses", G2.hardware)).toEqual(unchecked(G2.hardware));
});

test("the table says which pages bob refused with the operator's login, so a glasses page that could not pair is in the issue", () => {
  const refused = [{ origin: "https://even.example", count: 5, lastAt: 1, by: ["pairing" as const, "alerts" as const] }];
  expect(reportOf(run, refused)).toContain("| The T3 machine takes this app's requests over your tailnet | Refused https://even.example 5 times (pairing, alerts) |");
  expect(reportOf(run, [])).toContain("| The T3 machine takes this app's requests over your tailnet | Nothing refused |");
  expect(reportOf(run, null)).toContain("| The T3 machine takes this app's requests over your tailnet | Not read |");
});
