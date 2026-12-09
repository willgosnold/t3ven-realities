import { describe, expect, test } from "bun:test";
import { HOME_MACHINE, type Machine, type ShellItem } from "../t3/types.ts";
import { view } from "./loop.ts";
import { layout } from "./page.ts";
import { deck } from "./shell.ts";
import { initialState, top, type Msg, type State } from "./state.ts";
import { G2 } from "../surface/profile.ts";
import { T0, asking, clock, finished, run, snapshot } from "./screens/fixtures.ts";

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

  test("no card names a machine while every card comes from one, even with another connected", () => {
    const state = run(home(BOB), shellOf(LAPTOP, [snapshot(3, [])])).state;
    expect(deck(state).length).toBe(2);
    expect(aside(state)).toBe("");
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
    expect(aside(state)).toBe("");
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

describe("machines: one machine looks as it always did", () => {
  test("the home machine named or not, every page is the same, with no label and no tag", () => {
    const named = home(BOB);
    const plain = home();
    for (let a = named, b = plain, i = 0; i < 3; i++, a = run(a, next).state, b = run(b, next).state) {
      expect(layout(view(a), G2)).toEqual(layout(view(b), G2));
      expect(aside(a)).toBe("");
    }
    expect(deck(named).every((t) => t.machine === undefined)).toBe(true);
  });

  test("with the only other machine asleep, the deck is home's own again, untagged", () => {
    const state = run(laptopJoins(home(BOB)), { type: "machine.gone", id: LAPTOP.id }).state;
    expect(state.shell).toBe(state.machines.get(HOME_MACHINE)!.shell);
    expect(layout(view(state), G2)).toEqual(layout(view(home(BOB)), G2));
  });
});
