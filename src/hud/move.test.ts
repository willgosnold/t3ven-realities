import { describe, expect, test } from "bun:test";
import { HOME_MACHINE, type Machine, type ShellItem } from "../t3/types.ts";
import { view } from "./loop.ts";
import { startRow } from "./page.ts";
import { initialState, top, type Msg, type State } from "./state.ts";
import { T0, clock, finished, items, labels, run, snapshot, tapLabel } from "./screens/fixtures.ts";

const BOB: Machine = { id: HOME_MACHINE, label: "bob" };
const LAPTOP: Machine = { id: "env-laptop", label: "elitebook" };
const tap: Msg = { type: "tap", target: null };
/** The laptop's card sorts before bob's, and Now stays on the card it showed. */
const prev: Msg = { type: "scroll", edge: "top" };
const shellOf = (machine: Machine, list: ShellItem[]): Msg => ({ type: "t3.shell", items: list, machine });
const bobOnly = () => run(initialState(), { type: "t3.connection", status: "live" }, shellOf(BOB, [snapshot(10, [finished("b1")])]), clock(T0)).state;
const both = (state: State) => run(state, shellOf(LAPTOP, [snapshot(3, [finished("l1")])])).state;

describe("Move on a card's menu", () => {
  test("offers every other machine in the deck, and none while the deck has one", () => {
    expect(labels(view(run(bobOnly(), tap).state))).not.toContain("Move to elitebook");
    const moves = (state: State) => {
      const card = top(state);
      return [card.kind === "card" ? card.threadId : "", labels(view(state)).filter((l) => l.startsWith("Move"))];
    };
    const seen = [moves(run(both(bobOnly()), tap).state), moves(run(both(bobOnly()), prev, tap).state)];
    expect(seen.sort()).toEqual([["b1", ["Move to elitebook"]], ["l1", ["Move to bob"]]]);
  });

  test("T-3PO's card offers none: T-3PO lives on the home machine", () => {
    const withT3po = run(both(bobOnly()), shellOf(BOB, [snapshot(11, [finished("b1"), finished("t3po", { title: "T-3PO", tags: ["T-3PO"] })])])).state;
    let state = withT3po;
    for (let i = 0; i < 3; i++) {
      const card = top(run(state, tap).state);
      if (card.kind === "card" && card.threadId === "t3po") return expect(labels(view(run(state, tap).state)).filter((l) => l.startsWith("Move"))).toEqual([]);
      state = run(state, prev).state;
    }
    throw new Error("never reached T-3PO's card");
  });

  test("the menu never opens on it: a tap moves only what the operator moved the cursor onto", () => {
    const menu = view(run(both(bobOnly()), tap).state);
    expect(items(menu)[startRow(items(menu))]?.label).not.toMatch(/^Move/);
  });

  test("a tap goes back to Now, says Moving at once, and asks the driver to move it there", () => {
    const onLaptop = run(both(bobOnly()), tap).state;
    const card = top(onLaptop);
    const [label, threadId, to] = card.kind === "card" && card.threadId === "l1" ? ["Move to bob", "l1", BOB] : ["Move to elitebook", "b1", LAPTOP];
    const moved = tapLabel(onLaptop, label, view);
    expect(top(moved.state).kind).toBe("home");
    expect(view(moved.state).strip?.aside).toBe("Moving");
    expect(moved.effects).toContainEqual({ type: "t3.move", threadId, to });
  });
});
