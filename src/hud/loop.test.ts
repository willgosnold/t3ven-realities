import { describe, expect, test } from "bun:test";
import { update, view } from "./loop.ts";
import { initialState, pop, push, replace, top, type Effect, type Msg, type State } from "./state.ts";
import type { Item, Page } from "./page.ts";
import type { ShellItem, ThreadShell } from "../t3/types.ts";
import { decodeLatestReply } from "../t3/decode.ts";
import { openFromNow } from "./screens/fixtures.ts";

/** Now, whichever card it holds. */
const HOME = expect.objectContaining({ kind: "home" });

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
/** A msg, or msgs that depend on the state they start from, such as `openFromNow`. */
type Input = Msg | ((state: State) => Msg[]);

function run(state: State, ...inputs: Input[]): { state: State; effects: Effect[] } {
  const effects: Effect[] = [];
  for (const input of inputs) {
    for (const msg of typeof input === "function" ? input(state) : [input]) {
      const step = update(state, msg);
      state = step.state;
      effects.push(...step.effects);
    }
  }
  return { state, effects };
}
const open = (id: string) => (state: State) => openFromNow(state, id);
const live = (...threads: ThreadShell[]) =>
  run(initialState(), { type: "t3.connection", status: "live" }, { type: "t3.shell", items: [snapshot(10, threads)] }).state;

const items = (page: Page): Item[] => (page.body.kind === "text" ? [] : page.body.items);
const tapRow = (page: Page, label: string): Msg => ({ type: "tap", target: items(page).find((i) => i.label.endsWith(label))?.target ?? null });
const textOf = (page: Page) => (page.body.kind === "text" ? page.body.text : "");
const tap: Msg = { type: "tap", target: null };
const double: Msg = { type: "double" };

describe("navigation", () => {
  test("push, pop and replace work on the top of the stack, and the root stays", () => {
    const root = initialState();
    const thread = { kind: "thread", threadId: "a" } as const;
    expect(pop(root).nav).toEqual(root.nav);
    expect(push(root, thread).nav).toEqual([HOME, thread]);
    expect(pop(push(root, thread)).nav).toEqual(root.nav);
    expect(replace(push(root, thread), { kind: "thread", threadId: "b" }).nav).toEqual([HOME, { kind: "thread", threadId: "b" }]);
    expect(top(replace(root, thread))).toEqual(thread);
  });

  test("tap pushes the thread, double pops back, double at the root exits", () => {
    const home = live(thread("a"));
    const opened = run(home, open("a")).state;
    expect(opened.nav).toEqual([HOME, { kind: "thread", threadId: "a" }]);
    const back = run(opened, double);
    expect(back.state.nav).toEqual([HOME]);
    expect(back.effects).toContainEqual({ type: "cancel", effect: { type: "t3.subscribeThread", threadId: "a" } });
    expect(run(back.state, double).effects).toEqual([{ type: "app.exit" }]);
  });

  test("a menu row whose thread has gone does nothing", () => {
    const menu = run(live(thread("a")), tap).state;
    const shown = view(menu);
    const gone = run(menu, { type: "t3.shell", items: [snapshot(20, [])] }).state;
    expect(gone.nav).toEqual([HOME]);
    expect(run(gone, tapRow(shown, "Open")).state.nav).toEqual([HOME]);
  });

  test("a thread that vanishes pops back to home", () => {
    const opened = run(live(thread("a")), open("a")).state;
    const gone = run(opened, { type: "t3.shell", items: [{ kind: "thread.removed", sequence: 11, location: "active", threadId: "a" }] }).state;
    expect(gone.nav).toEqual([HOME]);
    expect(textOf(view(gone))).toStartWith("All clear");
  });
});

describe("latestReply", () => {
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
    run(live(thread("a", { pendingRuntimeRequest: approval(req) })), open("a"), tap).state;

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
