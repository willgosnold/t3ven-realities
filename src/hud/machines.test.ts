import { describe, expect, test } from "bun:test";
import { HOME_MACHINE, type Machine, type ShellItem } from "../t3/types.ts";
import { view } from "./loop.ts";
import { layout } from "./page.ts";
import { deck } from "./shell.ts";
import { initialState, push, top, type Msg, type State } from "./state.ts";
import { G2 } from "../surface/profile.ts";
import { T0, asking, clock, finished, run, snapshot, working } from "./screens/fixtures.ts";

const BOB: Machine = { id: HOME_MACHINE, label: "bob" };
const LAPTOP: Machine = { id: "env-laptop", label: "elitebook" };
const next: Msg = { type: "scroll", edge: "bottom" };
const tap: Msg = { type: "tap", target: null };

const shellOf = (machine: Machine | undefined, items: ShellItem[]): Msg => ({ type: "t3.shell", items, ...(machine && { machine }) });
const home = (machine?: Machine) => run(initialState(), { type: "t3.connection", status: "live" }, shellOf(machine, [snapshot(10, [finished("b1"), asking("b2")])]), clock(T0)).state;
const laptopJoins = (state: State) => run(state, shellOf(LAPTOP, [snapshot(3, [finished("l1")])])).state;
const aside = (s: State) => view(s).strip?.aside ?? "";

describe("machines: one deck from every machine", () => {
  test("a linked machine's threads join the deck, each carrying its machine", () => {
    const state = laptopJoins(home(BOB));
    expect(deck(state).map((t) => [t.id, t.machine?.label])).toEqual([["b2", "bob"], ["l1", "elitebook"], ["b1", "bob"]]);
  });

  test("a card names its machine while the deck holds two", () => {
    let state = laptopJoins(home(BOB));
    const seen: string[] = [];
    for (let i = 0; i < 3; i++, state = run(state, next).state) seen.push(aside(state));
    expect(seen).toEqual(["bob", "elitebook", "bob"]);
  });

  test("every card names its machine, with another connected that has no cards", () => {
    const state = run(home(BOB), shellOf(LAPTOP, [snapshot(3, [])])).state;
    expect(deck(state).length).toBe(2);
    expect(aside(state)).toBe("bob");
  });

  test("words from a linked machine's card go to that card's thread", () => {
    let state = run(laptopJoins(home(BOB)), next).state;
    state = run(state, tap).state;
    expect(top(state)).toEqual({ kind: "card", threadId: "l1" });
    const sent = run(state, { type: "tap", target: { kind: "quick", threadId: "l1", text: "Ship it" } });
    expect(sent.effects).toContainEqual({ type: "say", to: { kind: "thread", threadId: "l1" }, text: "Ship it", offered: true });
  });

  test("a machine that goes to sleep takes its cards with it, and a screen on one closes", () => {
    let state = run(laptopJoins(home(BOB)), next, tap).state;
    expect(top(state)).toEqual({ kind: "card", threadId: "l1" });
    state = run(state, { type: "machine.gone", id: LAPTOP.id }).state;
    expect(deck(state).map((t) => t.id)).toEqual(["b2", "b1"]);
    expect(top(state).kind).toBe("home");
    expect(aside(state)).toBe("bob");
  });

  test("back from sleep, its cards return without a peek on resting glasses", () => {
    let state = run(laptopJoins(home(BOB)), { type: "rest.settings", settings: { afterMs: 10_000, count: true } }).state;
    state = run(state, { type: "rest.due", id: state.rest.id }, { type: "machine.gone", id: LAPTOP.id }).state;
    expect(state.rest.kind).toBe("resting");
    state = laptopJoins(state);
    expect(state.rest.kind).toBe("resting");
    expect(deck(state).map((t) => t.id)).toContain("l1");
  });

  test("a stop on a linked machine peeks like any other", () => {
    let state = run(laptopJoins(home(BOB)), { type: "rest.settings", settings: { afterMs: 10_000, count: true } }).state;
    state = run(state, { type: "rest.due", id: state.rest.id }).state;
    state = run(state, shellOf(LAPTOP, [{ kind: "thread.updated", sequence: 4, location: "active", thread: asking("l2") }])).state;
    expect(state.rest).toMatchObject({ kind: "peek", threadIds: ["l2"] });
  });

  test("an asleep machine's shell is gone, so the home server's waits are all the phone counts", () => {
    const state = run(laptopJoins(home(BOB)), { type: "machine.gone", id: LAPTOP.id }).state;
    expect([...state.machines.keys()]).toEqual([HOME_MACHINE]);
  });
});

describe("machines: one machine still names it", () => {
  test("with the home machine alone, every card names it", () => {
    let state = home(BOB);
    const seen: string[] = [];
    for (let i = 0; i < 2; i++, state = run(state, next).state) seen.push(aside(state));
    expect(seen).toEqual(["bob", "bob"]);
    expect(deck(home(BOB)).every((t) => t.machine?.label === "bob")).toBe(true);
  });

  test("with the only other machine asleep, home's cards still name it", () => {
    const state = run(laptopJoins(home(BOB)), { type: "machine.gone", id: LAPTOP.id }).state;
    expect(aside(state)).toBe("bob");
  });

  test("a Working row names its machine", () => {
    const state = run(laptopJoins(home(BOB)), shellOf(LAPTOP, [{ kind: "thread.updated", sequence: 4, location: "active", thread: working("l3", 7) }])).state;
    const rows = view(push(state, { kind: "working" })).body;
    expect(rows.kind === "menu" && rows.items.map((r) => r.label)).toEqual([expect.stringMatching(/  \[elitebook\]$/)]);
  });
});

describe("machines: a thread T3 moves to another machine", () => {
  const MOVED = "thread:import:abc";
  /** The copy left on the laptop, and the continuation on bob, as T3 shows a move. */
  const departed = { ...finished("l1"), continuesAs: MOVED };
  const arriving = { ...finished(MOVED), status: "idle" as const, latestRunId: null, latestRunCompletedAt: null };
  const continuing = { ...working(MOVED, 1), latestRunId: "run-moved" };
  const done = { ...finished(MOVED), latestRunId: "run-moved", updatedAt: "2026-01-01T00:10:00.000Z", latestRunCompletedAt: "2026-01-01T00:10:00.000Z" };
  const onBob = (sequence: number, thread: ReturnType<typeof finished>): Msg => shellOf(BOB, [{ kind: "thread.updated", sequence, location: "active", thread }]);
  const onLaptop = (sequence: number, thread: ReturnType<typeof finished>): Msg => shellOf(LAPTOP, [{ kind: "thread.updated", sequence, location: "active", thread }]);
  const ids = (s: State) => deck(s).map((t) => `${t.id}@${t.machine?.label}`);

  test("one card throughout: arriving, the copy departing, the continuation at work, then done", () => {
    let state = laptopJoins(home(BOB));
    expect(ids(state)).toContain("l1@elitebook");
    state = run(state, onBob(11, arriving)).state;
    expect(ids(state).filter((id) => id.startsWith("l1") || id.startsWith(MOVED))).toEqual(["l1@elitebook"]);
    state = run(state, onLaptop(4, departed), onBob(12, continuing)).state;
    expect(ids(state).filter((id) => id.startsWith("l1") || id.startsWith(MOVED))).toEqual([]);
    state = run(state, onBob(13, done)).state;
    expect(ids(state).filter((id) => id.startsWith("l1") || id.startsWith(MOVED))).toEqual([`${MOVED}@bob`]);
  });

  test("the arrival and the departure raise no peek; the continuation's own finish does", () => {
    let state = run(laptopJoins(home(BOB)), { type: "rest.settings", settings: { afterMs: 10_000, count: true } }).state;
    state = run(state, { type: "rest.due", id: state.rest.id }).state;
    state = run(state, onBob(11, arriving), onLaptop(4, departed), onBob(12, continuing)).state;
    expect(state.rest.kind).toBe("resting");
    state = run(state, onBob(13, done)).state;
    expect(state.rest).toMatchObject({ kind: "peek", threadIds: [MOVED] });
  });

  test("the thread screen open on it follows it to its new id and machine, and shows the continuation at work", () => {
    let state = run(laptopJoins(home(BOB)), next, tap, { type: "tap", target: { kind: "card", threadId: "l1", action: "open" } }).state;
    expect(top(state)).toEqual({ kind: "thread", threadId: "l1" });
    state = run(state, onBob(11, arriving), onBob(12, continuing), onLaptop(4, departed)).state;
    expect(top(state)).toEqual({ kind: "thread", threadId: MOVED });
    expect(view(state).strip?.aside).toMatch(/^> .*bob$/);
  });

  test("the Now cursor on the card stays on it when the move lands after the continuation stopped", () => {
    let state = run(laptopJoins(home(BOB)), next).state;
    expect(aside(state)).toBe("elitebook");
    state = run(state, onBob(11, arriving), onBob(12, done), onLaptop(4, departed)).state;
    expect(top(state)).toMatchObject({ kind: "home", at: { threadId: MOVED } });
    expect(aside(state)).toBe("bob");
    expect(ids(state).filter((id) => id.startsWith("l1") || id.startsWith(MOVED))).toEqual([`${MOVED}@bob`]);
  });
});

describe("machines: a copy a move left behind", () => {
  test("leaves the screen stack as it was when no screen is on it", () => {
    const copy = { ...finished("l9"), continuesAs: "b1" };
    let state = run(laptopJoins(home(BOB)), shellOf(LAPTOP, [{ kind: "thread.updated", sequence: 4, location: "active", thread: copy }]), tap).state;
    const before = state.nav;
    state = run(state, shellOf(LAPTOP, [{ kind: "thread.updated", sequence: 5, location: "active", thread: { ...copy, title: "renamed" } }])).state;
    expect(state.nav).toBe(before);
  });
});
