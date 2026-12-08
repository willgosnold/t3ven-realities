import { describe, expect, test } from "bun:test";
import { view } from "./loop.ts";
import { layout, patch, targetAt } from "./page.ts";
import { changed, clock, finished, labels, live, MIN, run, T0, working } from "./screens/fixtures.ts";
import { top, type Msg, type State } from "./state.ts";
import { G2 } from "../surface/profile.ts";

const down: Msg = { type: "scroll", edge: "bottom" };
const up: Msg = { type: "scroll", edge: "top" };
const back: Msg = { type: "double" };
/** A tap as a text menu's surface sends it: the target of the row under the cursor on the page shown. */
const tap = (state: State): Msg => ({ type: "tap", target: targetAt(view(state), "text", null) });
const cursorRow = (state: State) => {
  const page = view(state);
  return page.body.kind === "menu" ? page.body.items[page.body.cursor ?? 0]?.label : undefined;
};
const onCardMenu = () => run(live([finished("a")]), { type: "tap", target: null }).state;

describe("a menu's cursor", () => {
  test("scroll moves it a row at a time, held at the first and last rows, and the page carries it", () => {
    const menu = onCardMenu();
    expect(labels(view(menu))).toEqual(["Open", "Talk", "Snooze", "Settle"]);
    expect(cursorRow(menu)).toBe("Open");
    expect(cursorRow(run(menu, up).state)).toBe("Open");
    expect(cursorRow(run(menu, down, down).state)).toBe("Snooze");
    expect(cursorRow(run(menu, down, down, down, down, down).state)).toBe("Settle");
    expect(cursorRow(run(menu, down, down, up).state)).toBe("Talk");
  });

  test("a tap does what the row under it says", () => {
    let state = run(onCardMenu(), down, down).state;
    state = run(state, tap(state)).state;
    expect(top(state)).toEqual({ kind: "snooze", threadId: "a" });
    expect(cursorRow(state)).toBe("1 hour");
    state = run(state, down, down).state;
    const snoozed = run({ ...state, now: T0 }, tap(state));
    expect(snoozed.effects).toContainEqual(expect.objectContaining({ type: "t3.snooze", threadId: "a" }));
  });

  test("a new menu starts on its first row, and so does one opened again", () => {
    const state = run(onCardMenu(), down, down).state;
    expect(cursorRow(run(state, tap(state)).state)).toBe("1 hour");
    const reopened = run(state, back, { type: "tap", target: null }).state;
    expect(cursorRow(reopened)).toBe("Open");
  });

  test("it stays on its row when rows come and go above it, and keeps its place when its row leaves", () => {
    const threads = [working("old", 30), working("mid", 20)];
    let state = run(live(threads), down, { type: "tap", target: null }, { type: "tap", target: { kind: "working" } }).state;
    expect(labels(view(state))).toEqual(["web: mid  15m", "web: old  30m"]);
    state = run(state, down).state;
    expect(cursorRow(state)).toBe("web: old  30m");
    state = run(state, changed(working("new", 0, { latestRunStartedAt: new Date(T0).toISOString() })), clock(T0 + MIN)).state;
    expect(labels(view(state))[0]).toBe("web: new");
    expect(cursorRow(state)).toBe("web: old  30m");
    state = run(state, changed(finished("old"))).state;
    expect(cursorRow(state)).toBe("web: mid  15m");
  });

  test("moving it, and opening and closing a menu over a card, are text updates in place", () => {
    const card = live([finished("a")]);
    const menu = onCardMenu();
    const swap = (a: State, b: State) => patch(layout(view(a), G2), layout(view(b), G2)).kind;
    expect([swap(card, menu), swap(menu, run(menu, down).state), swap(menu, run(menu, back).state)]).toEqual(["upgrade", "upgrade", "upgrade"]);
  });
});
