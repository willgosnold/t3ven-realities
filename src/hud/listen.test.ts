import { expect, test } from "bun:test";
import { G2 } from "../surface/profile.ts";
import { layout } from "./page.ts";
import { micMark, view } from "./loop.ts";
import { finished, live, openFromNow, run, working } from "./screens/fixtures.ts";
import { top, type Msg, type State } from "./state.ts";

const on: Msg[] = [{ type: "hardware", hardware: { ...G2.hardware, openMic: true } }, { type: "listen.name", on: true }];
const listening = (state: State) => [...state.issued.values()].filter((e) => e.type === "voice.wake");
const aside = (state: State) => view(state).strip?.aside ?? "";
const woke: Msg = { type: "voice.woke" };

test("with the setting on where the mic can stay open, the awake display listens for the name and says so on the strip", () => {
  const state = run(live([finished("a")]), ...on).state;
  expect(listening(state)).toEqual([{ type: "voice.wake", phrases: ["Hey T-3PO", "T-3PO"] }]);
  expect(aside(state)).toBe("mic");
});

test("the mark is a dot once the glyphs answer says the font draws it, and the word until then, so a font that skips the dot never hides an open mic", () => {
  const word = run(live([finished("a")]), ...on).state;
  const dot = run(word, { type: "hardware", hardware: { ...G2.hardware, openMic: true, glyphs: true } }).state;
  expect([micMark(false), micMark(true)]).toEqual(["mic", "\u25cf"]);
  expect(aside(dot)).toBe("\u25cf");
  const strip = (state: State) => JSON.stringify(layout(view(state), state.profile));
  expect(strip(dot)).toContain("\u25cf");
  expect(strip(word)).not.toContain("\u25cf");
  expect(strip(word)).toMatch(/  mic"/);
});

test("where the mic cannot stay open, or with the setting off, nothing listens and there is no mark", () => {
  for (const state of [run(live([finished("a")]), { type: "listen.name", on: true }).state, run(live([finished("a")]), on[0]!).state]) {
    expect(listening(state)).toEqual([]);
    expect(aside(state)).not.toMatch(/mic|\u25cf/);
  }
});

test("rest closes the mic and the mark goes; a peek opens it again", () => {
  const awake = run(live([working("a", 3)]), ...on, { type: "rest.settings", settings: { afterMs: 10_000, count: true } }).state;
  const resting = run(awake, { type: "rest.due", id: awake.rest.id }).state;
  expect(resting.rest.kind).toBe("resting");
  expect(listening(resting)).toEqual([]);
  expect(aside(resting)).toBe("");
  const peek = { ...resting, rest: { kind: "peek" as const, id: resting.rest.id + 1, threadIds: ["a"] } };
  expect(listening(run(peek, { type: "clock", now: 1 }).state)).toHaveLength(1);
});

test("a take, a hold included, has the mic: listening for the name stops while it runs", () => {
  const talking = run(live([finished("a")]), ...on, { type: "hold.start" }).state;
  expect(top(talking).kind).toBe("voice");
  expect(listening(talking)).toEqual([]);
});

test("the name heard on a thread's screen opens a take for T-3PO that carries on the speech the ear already has", () => {
  const now = run(live([working("a", 3)]), ...on).state;
  const thread = run(now, ...openFromNow(now, "a")).state;
  const { state, effects } = run(thread, woke);
  expect(top(state).kind).toBe("voice");
  expect(state.voice).toMatchObject({ to: { kind: "t3po" }, woke: true, held: false });
  expect(view(state).strip?.text).toBe("-> T-3PO");
  expect(effects).toContainEqual(expect.objectContaining({ type: "voice.listen", woke: true, revise: false }));
});

test("the name heard during a peek wakes the glasses into the take; heard while resting it does nothing", () => {
  const awake = run(live([working("a", 3)]), ...on, { type: "rest.settings", settings: { afterMs: 10_000, count: true } }).state;
  const resting = run(awake, { type: "rest.due", id: awake.rest.id }).state;
  expect(run(resting, woke).state.voice).toBeNull();
  const peek = { ...resting, rest: { kind: "peek" as const, id: resting.rest.id + 1, threadIds: ["a"] } };
  const after = run(peek, woke).state;
  expect(after.rest.kind).toBe("awake");
  expect(after.voice).toMatchObject({ to: { kind: "t3po" }, woke: true });
});
