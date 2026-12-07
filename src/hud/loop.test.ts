import { describe, expect, test } from "bun:test";
import { update, view } from "./loop.ts";
import { initialState, pop, push, replace, top, type Effect, type Msg, type State } from "./state.ts";
import type { Item, Page } from "./page.ts";
import type { ShellItem, ThreadShell } from "../t3/types.ts";
import { decodeLatestReply } from "../t3/decode.ts";

let clock = 0;
const thread = (id: string, over: Partial<ThreadShell> = {}): ThreadShell => ({
  id,
  projectId: "p1",
  title: id,
  status: "idle",
  pendingRuntimeRequest: null,
  lastError: null,
  updatedAt: new Date(Date.UTC(2026, 0, 1, 0, 0, clock++)).toISOString(),
  settledAt: null,
  settledOverride: null,
  archivedAt: null,
  parentThreadId: null,
  ...over,
});
const approval = (id = "req1") => ({ id, kind: "command" as const, blocking: true });
const snapshot = (seq: number, threads: ThreadShell[]): ShellItem => ({
  kind: "snapshot",
  snapshotSequence: seq,
  threads,
  archivedThreads: [],
  projects: [{ id: "p1", title: "proj" }],
  enrichment: false,
});
const updated = (seq: number, t: ThreadShell): Msg => ({ type: "t3.shell", items: [{ kind: "thread.updated", sequence: seq, location: "active", thread: t }] });

/** Runs msgs through `update` and collects every effect. */
function run(state: State, ...msgs: Msg[]): { state: State; effects: Effect[] } {
  const effects: Effect[] = [];
  for (const msg of msgs) {
    const step = update(state, msg);
    state = step.state;
    effects.push(...step.effects);
  }
  return { state, effects };
}
const live = (...threads: ThreadShell[]) =>
  run(initialState(), { type: "t3.connection", status: "live" }, { type: "t3.shell", items: [snapshot(10, threads)] }).state;

const items = (page: Page): Item[] => (page.body.kind === "text" ? [] : page.body.items);
const tapRow = (page: Page, label: string): Msg => ({ type: "tap", target: items(page).find((i) => i.label.endsWith(label))?.target ?? null });
const textOf = (page: Page) => (page.body.kind === "text" ? page.body.text : "");
const tap: Msg = { type: "tap", target: null };
const double: Msg = { type: "double" };

describe("home", () => {
  test("strip counts threads by glyph and shows the connection", () => {
    const state = live(
      thread("a", { pendingRuntimeRequest: approval() }),
      thread("b", { status: "running" }),
      thread("c", { status: "running" }),
      thread("d"),
    );
    expect(view(state).strip).toEqual({ text: "!1 >2", aside: "live" });
    expect(view(run(state, { type: "t3.connection", status: "offline" }).state).strip?.aside).toBe("offline");
  });

  test("strip says All clear when nothing is asking, waiting on approval or failed", () => {
    expect(view(live(thread("a", { status: "running" }), thread("b"))).strip?.text).toBe("All clear");
    expect(view(live(thread("a", { status: "failed" }), thread("b", { status: "running" }))).strip?.text).toBe("x1 >1");
  });

  test("rows sort by attention, then most recent, with a glyph each", () => {
    const state = live(
      thread("idle-old"),
      thread("failed", { status: "failed" }),
      thread("running", { status: "running" }),
      thread("question", { pendingRuntimeRequest: { id: "q", kind: "user_input", blocking: true } }),
      thread("approve", { status: "waiting", pendingRuntimeRequest: approval() }),
      thread("idle-new"),
    );
    expect(items(view(state)).map((i) => i.label)).toEqual([
      "? question", "! approve", "x failed", "> running", "  idle-new", "  idle-old",
    ]);
    expect(view(state).strip?.text).toBe("?1 !1 x1 >1");
  });

  test("hides settled, archived, and child threads", () => {
    const state = live(
      thread("ok"),
      thread("settled", { settledOverride: "settled" }),
      thread("child", { parentThreadId: "ok" }),
      thread("archived", { archivedAt: "2026-01-01T00:00:00Z" }),
    );
    expect(items(view(state)).map((i) => i.label)).toEqual(["  ok"]);
  });

  test("an empty shell shows a placeholder row that a tap ignores", () => {
    const state = live();
    expect(items(view(state))).toEqual([{ label: "(no active threads)" }]);
    expect(run(state, tapRow(view(state), "threads)")).state.nav).toEqual([{ kind: "home" }]);
  });

  test("snapshot sequence makes older thread events stale", () => {
    const state = live(thread("a", { title: "old" }));
    expect(items(view(run(state, updated(10, thread("a", { title: "stale" }))).state))[0]?.label).toBe("  old");
    expect(items(view(run(state, updated(11, thread("a", { title: "new" }))).state))[0]?.label).toBe("  new");
  });
});

describe("navigation", () => {
  test("push, pop and replace work on the top of the stack, and the root stays", () => {
    const root = initialState();
    const thread = { kind: "thread", threadId: "a" } as const;
    expect(pop(root).nav).toEqual(root.nav);
    expect(push(root, thread).nav).toEqual([{ kind: "home" }, thread]);
    expect(pop(push(root, thread)).nav).toEqual(root.nav);
    expect(replace(push(root, thread), { kind: "thread", threadId: "b" }).nav).toEqual([{ kind: "home" }, { kind: "thread", threadId: "b" }]);
    expect(top(replace(root, thread))).toEqual(thread);
  });

  test("tap pushes the thread, double pops back, double at the root exits", () => {
    const home = live(thread("a"));
    const opened = run(home, tapRow(view(home), "a")).state;
    expect(opened.nav).toEqual([{ kind: "home" }, { kind: "thread", threadId: "a" }]);
    const back = run(opened, double);
    expect(back.state.nav).toEqual([{ kind: "home" }]);
    expect(back.effects).toEqual([]);
    expect(run(back.state, double).effects).toEqual([{ type: "app.exit" }]);
  });

  test("a tap opens the row that was on the glasses, even after the rows reordered", () => {
    const state = live(thread("a", { updatedAt: "2026-01-02" }), thread("b", { updatedAt: "2026-01-01" }));
    const shown = view(state);
    expect(items(shown).map((i) => i.label)).toEqual(["  a", "  b"]);
    const reordered = run(state, updated(11, thread("b", { updatedAt: "2026-01-03" }))).state;
    expect(items(view(reordered)).map((i) => i.label)).toEqual(["  b", "  a"]);
    const firstRow: Msg = { type: "tap", target: items(shown)[0]!.target! };
    expect(run(reordered, firstRow).state.nav.at(-1)).toEqual({ kind: "thread", threadId: "a" });
  });

  test("a tap on a row whose thread has gone does nothing", () => {
    const state = live(thread("a"));
    const shown = view(state);
    const gone = run(state, { type: "t3.shell", items: [snapshot(20, [])] }).state;
    expect(run(gone, tapRow(shown, "a")).state.nav).toEqual([{ kind: "home" }]);
  });

  test("a thread that vanishes pops back to home", () => {
    const opened = run(live(thread("a")), { type: "tap", target: { kind: "thread", threadId: "a" } }).state;
    const gone = run(opened, { type: "t3.shell", items: [{ kind: "thread.removed", sequence: 11, location: "active", threadId: "a" }] }).state;
    expect(gone.nav).toEqual([{ kind: "home" }]);
    expect(view(gone).body.kind).toBe("list");
  });
});

describe("thread", () => {
  const open = (state: State, id = "a") => run(state, { type: "tap", target: { kind: "thread", threadId: id } });

  test("shows project and title in the strip, the reply as plain text within 999 bytes", () => {
    const text = "# Title\n```ts\nconst a = `b`;\n```\nSee [the docs](http://x.y) and **bold** *it*.\n" + "z".repeat(3000);
    const t = thread("a", { status: "completed" });
    const state = run(open(live(t)).state, { type: "t3.reply", threadId: "a", at: t.updatedAt, reply: { role: "assistant", text } }).state;
    const page = view(state);
    expect(page.strip).toEqual({ text: "proj: a", aside: "completed" });
    expect(textOf(page).length).toBeLessThanOrEqual(999);
    expect(textOf(page)).toContain("Title\nconst a = b;\nSee the docs and bold it.");
    expect(textOf(page)).not.toMatch(/[`*#]|\]\(/);
    expect(textOf(page).endsWith("[2x: back]")).toBe(true);
  });

  test("offers approval only when one is pending, and a tap opens it", () => {
    const plain = open(live(thread("a"))).state;
    expect(textOf(view(plain)).endsWith("[tap: approve] [2x: back]")).toBe(false);
    expect(run(plain, tap).state.nav.at(-1)).toEqual({ kind: "actions", threadId: "a" });

    const pending = open(live(thread("a", { pendingRuntimeRequest: approval("r9") }))).state;
    expect(textOf(view(pending))).toStartWith("! approval needed: command");
    expect(textOf(view(pending)).endsWith("[tap: approve] [2x: back]")).toBe(true);
    expect(run(pending, tap).state.nav.at(-1)).toEqual({ kind: "approve", threadId: "a", requestId: "r9" });
  });

  test("fetches the reply once per thread update, and only while live", () => {
    const t = thread("a");
    const opened = open(live(t));
    const fetchAt = (at: string): Effect => ({ type: "t3.fetchReply", threadId: "a", at });
    expect(opened.effects.filter((e): boolean => e.type === "t3.fetchReply")).toEqual([fetchAt(t.updatedAt)]);
    expect(textOf(view(opened.state))).toContain("(loading...)");
    expect(run(opened.state, { type: "scroll", edge: "bottom" }).effects).toEqual([]);

    const loaded = run(opened.state, { type: "t3.reply", threadId: "a", at: t.updatedAt, reply: { role: "assistant", text: "done" } });
    expect(loaded.effects).toEqual([]);
    expect(textOf(view(loaded.state))).toStartWith("done");

    const moved = run(loaded.state, updated(11, thread("a", { updatedAt: "2027-01-01T00:00:00Z" })));
    expect(moved.effects).toEqual([fetchAt("2027-01-01T00:00:00Z")]);

    const offline = run(opened.state, { type: "t3.connection", status: "offline" });
    expect(offline.effects).toEqual([]);
    expect(run(offline.state, { type: "t3.connection", status: "live" }).effects).toEqual([fetchAt(t.updatedAt)]);
  });

  test("the transcript decoder picks the newest assistant or user message", () => {
    const entry = (type: string, text = "") => ({ position: 0, item: { type, text } });
    const transcript = { items: [entry("user_message", "q"), entry("assistant_message", "answer"), entry("command_execution"), entry("reasoning", "hmm")] };
    expect(decodeLatestReply(transcript)).toEqual({ role: "assistant", text: "answer" });
    expect(decodeLatestReply({ items: [entry("user_message", "only me")] })).toEqual({ role: "user", text: "only me" });
    expect(decodeLatestReply({ items: [] })).toBeNull();
  });
});

describe("approve", () => {
  const onApprove = (req = "req1") =>
    run(live(thread("a", { pendingRuntimeRequest: approval(req) })), { type: "tap", target: { kind: "thread", threadId: "a" } }, tap).state;

  test("is a plain list of Allow, Allow for session and Deny under the thread's name", () => {
    const page = view(onApprove());
    expect(page.strip).toEqual({ text: "proj: a", aside: "! command" });
    expect(page.body.kind).toBe("list");
    expect(items(page).map((i) => i.label)).toEqual(["Allow", "Allow for session", "Deny"]);
  });

  test("each choice answers the request on screen and pops back to the thread", () => {
    const state = onApprove();
    const page = view(state);
    const answers = items(page).map((item) => {
      const out = run(state, { type: "tap", target: item.target! });
      expect(out.state.nav.at(-1)).toEqual({ kind: "thread", threadId: "a" });
      return out.effects.filter((e) => e.type === "t3.respond");
    });
    expect(answers).toEqual([
      [{ type: "t3.respond", threadId: "a", requestId: "req1", decision: "accept" }],
      [{ type: "t3.respond", threadId: "a", requestId: "req1", decision: "acceptForSession" }],
      [{ type: "t3.respond", threadId: "a", requestId: "req1", decision: "decline" }],
    ]);
  });

  test("double leaves the request pending and goes back to the thread", () => {
    const out = run(onApprove(), double);
    expect(out.state.nav.at(-1)).toEqual({ kind: "thread", threadId: "a" });
    expect(out.effects.filter((e) => e.type === "t3.respond")).toEqual([]);
  });

  test("a request that resolves while on screen falls back to the thread and is never answered", () => {
    const state = onApprove();
    const shown = view(state);
    const resolved = run(state, updated(11, thread("a"))).state;
    expect(resolved.nav.at(-1)).toEqual({ kind: "thread", threadId: "a" });
    const out = run(resolved, tapRow(shown, "Deny"));
    expect(out.effects.filter((e) => e.type === "t3.respond")).toEqual([]);
  });

  test("a different request replacing the one on screen is not answered with the old card", () => {
    const state = onApprove("old");
    const shown = view(state);
    const replaced = run(state, updated(11, thread("a", { pendingRuntimeRequest: approval("new") }))).state;
    const out = run(replaced, tapRow(shown, "Allow"));
    expect(out.effects.filter((e) => e.type === "t3.respond")).toEqual([]);
  });
});
