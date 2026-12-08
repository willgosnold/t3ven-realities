import { describe, expect, test } from "bun:test";
import { view } from "./loop.ts";
import { layout, patch, targetAt } from "./page.ts";
import { asking, changed, clock, finished, iso, labels, live, MIN, run, T0, working } from "./screens/fixtures.ts";
import { top, type Msg, type State } from "./state.ts";
import { G2, withMenus } from "../surface/profile.ts";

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

describe("the cursor never starts or lands on a row that sends", () => {
  const t3po = finished("t3po", { title: "T-3PO", tags: ["T-3PO"], latestRunId: "r1", latestRunStartedAt: iso(T0 - 5 * MIN), latestRunCompletedAt: iso(T0 - 4 * MIN) });
  const launched = working("child", 4, { createdAt: iso(T0 - 4.5 * MIN) });
  const suggest = (threadId: string, text: string): Msg => ({ type: "t3.suggestion", threadId, suggestion: { runId: "r1", text } });
  const open: Msg = { type: "tap", target: null };
  const asList = (state: State): State => ({ ...state, profile: withMenus(state.profile, "list") });
  /** The row a firmware list highlights after a rebuild: its first. */
  const listFirst = (state: State) => labels(view(state))[0];

  test("a card's menu opens on Open, with the rows that send above it, one swipe up", () => {
    const state = run(live([t3po, launched]), suggest("t3po", "commit this"), open).state;
    expect(labels(view(state))).toEqual(["Undo", 'Send "commit this"', "Open", "Talk", "Snooze", "Settle"]);
    expect(cursorRow(state)).toBe("Open");
    expect(cursorRow(run(state, up).state)).toBe('Send "commit this"');
    expect(cursorRow(run(state, up, up).state)).toBe("Undo");
    expect(tap(state)).toEqual({ type: "tap", target: { kind: "card", threadId: "t3po", action: "open" } });
  });

  test("a question's menu opens on Answer", () => {
    const state = run(live([asking("q", { latestRunId: "r1" })]), suggest("q", "use the first"), open).state;
    expect(cursorRow(state)).toBe("Answer");
  });

  test("on firmware lists, Open is the first row, so a rebuild's highlight lands on it, and the rows that send follow it", () => {
    const state = asList(run(live([t3po, launched]), suggest("t3po", "commit this"), open).state);
    expect(labels(view(state))).toEqual(["Open", "Undo", 'Send "commit this"', "Talk", "Snooze", "Settle"]);
    expect(targetAt(view(state), "list", 0)).toEqual({ kind: "card", threadId: "t3po", action: "open" });
  });

  test("Quick reply, opened to send, starts on its first row on either path", () => {
    const quick = run(live([finished("a")]), open, { type: "tap", target: { kind: "card", threadId: "a", action: "open" } }, open, down).state;
    const state = run(quick, tap(quick)).state;
    expect(top(state).kind).toBe("quick");
    expect(cursorRow(state)).toBe("Continue");
    expect(listFirst(asList(state))).toBe("Continue");
  });

  test("when Undo leaves from under the cursor, it lands on Open, not on the reply that took Undo's place", () => {
    let state = run(live([t3po, launched]), suggest("t3po", "commit this"), open, up, up).state;
    expect(cursorRow(state)).toBe("Undo");
    state = run(state, changed({ ...launched, status: "completed" })).state;
    expect(labels(view(state))).toEqual(['Send "commit this"', "Open", "Talk", "Snooze", "Settle"]);
    expect(cursorRow(state)).toBe("Open");
    expect(run(state, tap(state)).effects.filter((e) => e.type === "say")).toEqual([]);
  });

  test("a suggestion that arrives after the menu opened leaves the cursor on Open, on either path", () => {
    const before = run(live([finished("a", { latestRunId: "r1" })]), open).state;
    expect(cursorRow(before)).toBe("Open");
    const after = run(before, suggest("a", "commit this")).state;
    expect(labels(view(after))).toEqual(['Send "commit this"', "Open", "Talk", "Snooze", "Settle"]);
    expect(cursorRow(after)).toBe("Open");
    expect(listFirst(asList(before))).toBe("Open");
    expect(listFirst(asList(after))).toBe("Open");
  });

  test("back on a card's menu from its snooze choices, the cursor is on Open again", () => {
    const state = run(live([finished("a", { latestRunId: "r1" })]), suggest("a", "commit this"), open, down, down).state;
    expect(cursorRow(state)).toBe("Snooze");
    const back = run(state, tap(state), { type: "double" }).state;
    expect(top(back).kind).toBe("card");
    expect(cursorRow(back)).toBe("Open");
  });
});
