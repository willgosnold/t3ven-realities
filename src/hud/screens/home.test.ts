import { describe, expect, test } from "bun:test";
import { update, view } from "../loop.ts";
import { initialState, type Effect, type Msg, type State } from "../state.ts";
import type { Item, Page } from "../page.ts";
import type { ProjectShell, ShellItem, ThreadShell } from "../../t3/types.ts";

const T0 = Date.UTC(2026, 0, 1, 12, 0, 0);
const iso = (ms: number) => new Date(ms).toISOString();
const MIN = 60_000;

let order = 0;
const thread = (id: string, over: Partial<ThreadShell> = {}): ThreadShell => ({
  id,
  projectId: "web",
  title: id,
  status: "idle",
  pendingRuntimeRequest: null,
  lastError: null,
  updatedAt: iso(T0 - 3600_000 + order++ * 1000),
  settledAt: null,
  settledOverride: null,
  archivedAt: null,
  parentThreadId: null,
  lastVisitedAt: null,
  unseen: null,
  latestRunStartedAt: null,
  ...over,
});
const asking = (id: string, over: Partial<ThreadShell> = {}) =>
  thread(id, { status: "waiting", pendingRuntimeRequest: { id: `q-${id}`, kind: "user_input", blocking: true }, ...over });
const approving = (id: string) => thread(id, { status: "waiting", pendingRuntimeRequest: { id: `a-${id}`, kind: "command", blocking: true } });
const failed = (id: string, over: Partial<ThreadShell> = {}) => thread(id, { status: "failed", unseen: "failed", ...over });
const finished = (id: string, over: Partial<ThreadShell> = {}) => thread(id, { status: "completed", unseen: "finished", ...over });
const working = (id: string, startedMinAgo: number, over: Partial<ThreadShell> = {}) =>
  thread(id, { status: "running", latestRunStartedAt: iso(T0 - startedMinAgo * MIN), updatedAt: iso(T0), ...over });

const PROJECTS: ProjectShell[] = [
  { id: "web", title: "web" },
  { id: "api", title: "api" },
  { id: "remnant", title: "remnant-decomposition" },
];
const snapshot = (seq: number, threads: ThreadShell[], projects = PROJECTS, enrichment = false): ShellItem => ({
  kind: "snapshot",
  snapshotSequence: seq,
  threads,
  archivedThreads: [],
  projects,
  enrichment,
});
let seq = 100;
const changed = (t: ThreadShell): Msg => ({ type: "t3.shell", items: [{ kind: "thread.updated", sequence: ++seq, location: "active", thread: t }] });
const clock = (ms: number): Msg => ({ type: "clock", now: ms });

function run(state: State, ...msgs: Msg[]): { state: State; effects: Effect[] } {
  const effects: Effect[] = [];
  for (const msg of msgs) {
    const step = update(state, msg);
    state = step.state;
    effects.push(...step.effects);
  }
  return { state, effects };
}
const live = (threads: ThreadShell[], projects = PROJECTS) =>
  run(initialState(), { type: "t3.connection", status: "live" }, { type: "t3.shell", items: [snapshot(10, threads, projects)] }, clock(T0)).state;

const items = (page: Page): Item[] => (page.body.kind === "text" ? [] : page.body.items);
const labels = (page: Page): string[] => items(page).map((i) => i.label);

describe("home order", () => {
  test("questions, approvals, failed, finished unseen, working, then the rest by recency", () => {
    const state = live([
      thread("idle-old"),
      working("work", 1),
      finished("done"),
      failed("broke"),
      asking("ask"),
      approving("allow"),
      thread("idle-new"),
    ]);
    expect(labels(view(state))).toEqual([
      "? web: ask", "! web: allow", "x web: broke", "+ web: done", "> web: work", "  web: idle-new", "  web: idle-old",
    ]);
  });

  test("a failure or a finish the operator has seen is no longer news", () => {
    const state = live([thread("seen-fail", { status: "failed" }), thread("seen-done", { status: "completed" }), working("work", 1)]);
    expect(labels(view(state))).toEqual(["> web: work", "  web: seen-done", "  web: seen-fail"]);
    expect(view(state).strip?.text).toBe("All clear");
  });

  test("working rows hold their order while the agents work, newest run first", () => {
    const state = live([working("older", 9), working("newer", 2)]);
    expect(labels(view(state))).toEqual(["> web: newer", "> web: older  5m"]);
    const busy = run(state, changed(working("older", 9, { updatedAt: iso(T0 + 5000) }))).state;
    expect(labels(view(busy))).toEqual(labels(view(state)));
  });

  test("a finished thread loses its + once the operator has seen it", () => {
    const state = live([finished("done"), working("work", 1)]);
    expect(labels(view(state))[0]).toBe("+ web: done");
    const seen = run(state, changed(thread("done", { status: "completed", unseen: null, updatedAt: iso(T0) }))).state;
    expect(labels(view(seen))).toEqual(["> web: work", "  web: done"]);
    expect(view(seen).strip?.text).toBe("All clear");
  });
});

describe("home strip", () => {
  test("non-zero counts by glyph in table order, then the connection", () => {
    const state = live([asking("a"), finished("b"), finished("c"), working("d", 1), thread("e"), failed("f")]);
    expect(view(state).strip).toEqual({ text: "?1 x1 +2 >1", aside: "live" });
    expect(view(run(state, { type: "t3.connection", status: "offline" }).state).strip?.aside).toBe("offline");
  });

  test("All clear when nothing is asking, pending, failed or finished unseen", () => {
    expect(view(live([working("a", 1), thread("b")])).strip?.text).toBe("All clear");
    expect(view(live([])).strip?.text).toBe("All clear");
    expect(view(live([approving("a")])).strip?.text).toBe("!1");
    expect(view(live([finished("a"), working("b", 1)])).strip?.text).toBe("+1 >1");
  });
});

describe("home rows", () => {
  test("a long project shows its first word, and a long title gives way to the time", () => {
    const title = "Refactor the bounded snapshot loader so every subscriber skips re-rendering unchanged projects";
    const state = live([working("w", 50, { projectId: "remnant", title }), finished("f", { projectId: "remnant", title })]);
    const [done, work] = labels(view(state));
    expect(work).toStartWith("> remnant: Refactor the bounded");
    expect(work).toEndWith("...  45m");
    expect(done).toStartWith("+ remnant: Refactor the bounded");
    expect(done).toEndWith("...");
    for (const l of [done!, work!]) expect(l.length).toBeLessThanOrEqual(63);
  });

  test("a title of narrow letters runs into the 63-byte row limit before the edge, and the time still shows", () => {
    const [row] = labels(view(live([working("w", 20, { title: "fill in it till it is still ".repeat(4) })])));
    expect(row!.length).toBeLessThanOrEqual(63);
    expect(row).toEndWith("...  15m");
  });

  test("a thread whose project is unknown shows its title alone", () => {
    expect(labels(view(live([thread("lone", { projectId: "gone" })])))).toEqual(["  lone"]);
  });

  test("elapsed time steps 5m, 10m, 15m, 30m, 45m, then hours and days", () => {
    const at = (min: number) => labels(view(live([working("w", min)])))[0];
    expect([3, 5, 12, 14, 16, 31, 59, 61, 150, 1500].map(at)).toEqual([
      "> web: w", "> web: w  5m", "> web: w  10m", "> web: w  10m", "> web: w  15m", "> web: w  30m",
      "> web: w  45m", "> web: w  1h", "> web: w  2h", "> web: w  1d",
    ]);
  });

  test("only working rows show time", () => {
    const state = live([asking("ask", { latestRunStartedAt: iso(T0 - 30 * MIN) }), finished("done", { latestRunStartedAt: iso(T0 - 30 * MIN) })]);
    expect(labels(view(state))).toEqual(["? web: ask", "+ web: done"]);
  });

  test("five working agents over two hours change the list at most once per five-minute mark", () => {
    const starts = [0, 2, 3, 7, 11];
    let state = live(starts.map((m, i) => working(`w${i}`, m)));
    let shown = labels(view(state));
    let changes = 0;
    for (let s = 1; s <= 2 * 3600; s += 7) {
      state = run(state, clock(T0 + s * 1000)).state;
      if (s % 5 === 0) state = run(state, changed(working(`w${s % 5}`, starts[s % 5]!, { updatedAt: iso(T0 + s * 1000) }))).state;
      const next = labels(view(state));
      if (next.join("\n") !== shown.join("\n")) changes++;
      shown = next;
    }
    expect(changes).toBeLessThanOrEqual(24);
    expect(changes).toBeGreaterThan(0);
  });
});

describe("home clock", () => {
  test("wants the clock while a working row can show its time, and drops it after", () => {
    const boot = run(initialState(), { type: "t3.shell", items: [snapshot(10, [working("w", 1)])] });
    expect(boot.effects).toEqual([{ type: "clock" }]);
    const done = run(boot.state, changed(finished("w")));
    expect(done.effects).toEqual([{ type: "cancel", effect: { type: "clock" } }]);
    expect(run(initialState(), { type: "t3.shell", items: [snapshot(10, [thread("idle")])] }).effects).toEqual([]);
  });

  test("without T3's start time, a row counts from when the HUD saw the thread start working", () => {
    const state = live([thread("w", { updatedAt: iso(T0 - 30 * MIN) })]);
    const started = run(state, changed(thread("w", { status: "running", updatedAt: iso(T0 - 20 * MIN) }))).state;
    expect(labels(view(started))).toEqual(["> web: w  15m"]);
  });
});

describe("home size", () => {
  test("twenty threads fill the list; more keep the most urgent nineteen and say there are more", () => {
    const twenty = live(Array.from({ length: 20 }, (_, i) => thread(`t${i}`)));
    expect(items(view(twenty))).toHaveLength(20);
    expect(items(view(twenty)).every((i) => i.target)).toBe(true);

    const many = live([...Array.from({ length: 24 }, (_, i) => thread(`t${i}`)), asking("ask")]);
    const rows = items(view(many));
    expect(rows).toHaveLength(20);
    expect(rows[0]!.label).toBe("? web: ask");
    expect(rows[19]).toEqual({ label: "  ... more" });
    const another = run(many, changed(thread("t99", { updatedAt: iso(T0 - 9 * 3600_000) }))).state;
    expect(labels(view(another))).toEqual(labels(view(many)));
    expect(run(many, { type: "tap", target: rows[19]!.target ?? null }).state.nav).toEqual([{ kind: "home" }]);
  });

  test("an empty shell shows a placeholder row that a tap ignores", () => {
    const state = live([]);
    expect(items(view(state))).toEqual([{ label: "(no active threads)" }]);
    expect(run(state, { type: "tap", target: null }).state.nav).toEqual([{ kind: "home" }]);
  });

  test("hides settled, archived, and child threads", () => {
    const state = live([
      thread("ok"),
      thread("settled", { settledOverride: "settled" }),
      thread("child", { parentThreadId: "ok" }),
      thread("archived", { archivedAt: "2026-01-01T00:00:00Z" }),
    ]);
    expect(labels(view(state))).toEqual(["  web: ok"]);
  });
});

describe("home taps", () => {
  test("a tap opens the thread that was on the glasses, even after the rows reordered", () => {
    const state = live([working("a", 1), thread("b")]);
    const shown = view(state);
    expect(labels(shown)).toEqual(["> web: a", "  web: b"]);
    const reordered = run(state, changed(asking("b"))).state;
    expect(labels(view(reordered))).toEqual(["? web: b", "> web: a"]);
    const firstRow: Msg = { type: "tap", target: items(shown)[0]!.target! };
    expect(run(reordered, firstRow).state.nav.at(-1)).toEqual({ kind: "thread", threadId: "a" });
  });

  test("snapshot sequence makes older thread events stale", () => {
    const state = live([thread("a", { title: "old" })]);
    const at = (s: number, title: string) =>
      labels(view(run(state, { type: "t3.shell", items: [{ kind: "thread.updated", sequence: s, location: "active", thread: thread("a", { title }) }] }).state));
    expect(at(10, "stale")).toEqual(["  web: old"]);
    expect(at(11, "new")).toEqual(["  web: new"]);
  });

  test("a project enrichment refreshes known projects and never drops the others", () => {
    const state = live([thread("a", { projectId: "web" }), thread("b", { projectId: "api" })]);
    const enriched = run(state, { type: "t3.shell", items: [snapshot(10, [], [{ id: "api", title: "api" }], true)] }).state;
    expect(labels(view(state))).toEqual(["  api: b", "  web: a"]);
    expect(labels(view(enriched))).toEqual(["  api: b", "  web: a"]);
    const opened = run(enriched, { type: "tap", target: { kind: "thread", threadId: "a" } }).state;
    expect(view(opened).strip?.text).toBe("web: a");
  });
});
