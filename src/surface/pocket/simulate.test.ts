import { expect, test } from "bun:test";
import { G2, POCKET } from "../profile.ts";
import { press, show } from "./shown.ts";
import { decodeSimulate, delayOf, NO_SIMULATE, simulatedGestures, survives } from "./simulate.ts";

const card = show(null, { body: { kind: "text", text: "card" } }, POCKET);

test("dropping holds keeps the pad's holds from the app", () => {
  const gestures = (dropHolds: boolean) => simulatedGestures(POCKET.gestures, { ...NO_SIMULATE, dropHolds });
  expect(press(card, "hold.start", gestures(false)).msg).toEqual({ type: "hold.start" });
  expect(press(card, "hold.start", gestures(true)).msg).toBeNull();
  expect(press(card, "tap", gestures(true)).msg).toEqual({ type: "tap", target: null });
});

test("with nothing simulated a hold reaches the app, whatever the hold answer says", () => {
  const unanswered = { ...POCKET, hardware: { ...POCKET.hardware, hold: false } };
  expect(press(show(null, { body: { kind: "text", text: "card" } }, unanswered), "hold.start", simulatedGestures(G2.gestures, NO_SIMULATE)).msg).toEqual({ type: "hold.start" });
});

test("pocket starts with every answer true: a browser we control is no guess", () => {
  expect(Object.values(POCKET.hardware).every(Boolean)).toBe(true);
});

test("dropping releases lets a hold start and loses its end", () => {
  const sim = { ...NO_SIMULATE, dropReleases: true };
  expect(survives("hold.start", sim)).toBe(true);
  expect(survives("hold.end", sim)).toBe(false);
  expect(survives("hold.end", NO_SIMULATE)).toBe(true);
});

test("a rebuild and a text update each show late by their own delay", () => {
  const sim = { ...NO_SIMULATE, rebuildMs: 1000, updateMs: 200 };
  expect([delayOf("rebuild", sim), delayOf("upgrade", sim)]).toEqual([1000, 200]);
});

test("stored settings decode, and anything not on offer falls back to off", () => {
  expect(decodeSimulate(JSON.stringify({ dropHolds: true, rebuildMs: 2000, updateMs: 7 }))).toEqual({ dropHolds: true, dropReleases: false, rebuildMs: 2000, updateMs: 0 });
  expect(decodeSimulate("not json")).toEqual(NO_SIMULATE);
  expect(decodeSimulate(null)).toEqual(NO_SIMULATE);
});
