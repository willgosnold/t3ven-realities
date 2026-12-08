import { describe, expect, test } from "bun:test";
import { view } from "../loop.ts";
import { initialState, push, type State } from "../state.ts";
import type { ThreadShell } from "../../t3/types.ts";
import { MIN, T0, changed, clock, finished, iso, items, labels, live, run, snapshot, thread, working } from "./fixtures.ts";

/** The Working list over a shell of `threads`. */
const list = (threads: ThreadShell[]) => push(live(threads), { kind: "working" });
const rows = (state: State) => labels(view(state));

describe("Working", () => {
  test("only threads at work, the newest run first, holding still while they work", () => {
    const state = list([working("older", 9), working("newer", 2), finished("done"), thread("idle")]);
    expect(rows(state)).toEqual(["web: newer", "web: older  5m"]);
    expect(view(state).strip).toEqual({ text: "Working", aside: "> 2" });
    expect(rows(run(state, changed(working("older", 9, { updatedAt: iso(T0 + 5000) }))).state)).toEqual(rows(state));
  });

  test("says so when no agent is working, and that row does nothing", () => {
    const state = list([finished("done")]);
    expect(items(view(state))).toEqual([{ label: "(no agents working)" }]);
    expect(run(state, { type: "tap", target: null }).state.nav).toEqual(state.nav);
  });

  test("a long project shows its first word, and a long title gives way to the time", () => {
    const title = "Refactor the bounded snapshot loader so every subscriber skips re-rendering unchanged projects";
    const [row] = rows(list([working("w", 50, { projectId: "remnant", title })]));
    expect(row).toStartWith("remnant: Refactor the bounded");
    expect(row).toEndWith("...  45m");
    expect(row!.length).toBeLessThanOrEqual(63);
  });

  test("a title of narrow letters runs into the 63-byte row limit before the edge, and the time still shows", () => {
    const [row] = rows(list([working("w", 20, { title: "fill in it till it is still ".repeat(4) })]));
    expect(row!.length).toBeLessThanOrEqual(63);
    expect(row).toEndWith("...  15m");
  });

  test("a thread whose project is unknown shows its title alone", () => {
    expect(rows(list([working("lone", 1, { projectId: "gone" })]))).toEqual(["lone"]);
  });

  test("elapsed time steps 5m, 10m, 15m, 30m, 45m, then hours and days", () => {
    const at = (min: number) => rows(list([working("w", min)]))[0];
    expect([3, 5, 12, 14, 16, 31, 59, 61, 150, 1500].map(at)).toEqual([
      "web: w", "web: w  5m", "web: w  10m", "web: w  10m", "web: w  15m", "web: w  30m", "web: w  45m", "web: w  1h", "web: w  2h", "web: w  1d",
    ]);
  });

  test("without T3's start time, a row counts from when the HUD saw the thread start working", () => {
    const state = live([thread("w", { updatedAt: iso(T0 - 30 * MIN) })]);
    const started = run(state, changed(thread("w", { status: "running", updatedAt: iso(T0 - 20 * MIN) }))).state;
    expect(rows(push(started, { kind: "working" }))).toEqual(["web: w  15m"]);
  });

  test("five working agents over two hours change the list at most once per five-minute mark", () => {
    const starts = [0, 2, 3, 7, 11];
    let state = list(starts.map((m, i) => working(`w${i}`, m)));
    let shown = rows(state);
    let changes = 0;
    for (let s = 1; s <= 2 * 3600; s += 7) {
      state = run(state, clock(T0 + s * 1000)).state;
      if (s % 5 === 0) state = run(state, changed(working(`w${s % 5}`, starts[s % 5]!, { updatedAt: iso(T0 + s * 1000) }))).state;
      const next = rows(state);
      if (next.join("\n") !== shown.join("\n")) changes++;
      shown = next;
    }
    expect(changes).toBeLessThanOrEqual(24);
    expect(changes).toBeGreaterThan(0);
  });

  test("twenty threads fill the list; more keep the newest nineteen and say there are more", () => {
    expect(items(view(list(Array.from({ length: 20 }, (_, i) => working(`t${i}`, i)))))).toHaveLength(20);
    const many = list(Array.from({ length: 24 }, (_, i) => working(`t${i}`, i)));
    const shown = items(view(many));
    expect(shown).toHaveLength(20);
    expect(shown[0]!.label).toBe("web: t0");
    expect(shown[19]).toEqual({ label: "... more" });
  });

  test("wants the clock while a row can show its time", () => {
    const want = (threads: ThreadShell[]) => {
      const shown = run(initialState(), { type: "t3.shell", items: [snapshot(10, threads)] }, { type: "tap", target: null }, { type: "tap", target: { kind: "working" } });
      return [...shown.state.issued.values()];
    };
    expect(want([working("w", 1)])).toEqual([{ type: "clock" }]);
    expect(want([thread("w", { status: "running" })])).toEqual([]);
  });
});
