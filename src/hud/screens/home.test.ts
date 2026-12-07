import { describe, expect, test } from "bun:test";
import { update, view } from "../loop.ts";
import { initialState, type Effect, type Msg, type State } from "../state.ts";
import type { Item, Page } from "../page.ts";
import type { ProjectShell, ShellItem, ThreadShell } from "../../t3/types.ts";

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
  lastVisitedAt: null,
  unseen: null,
  ...over,
});
const PROJECTS: ProjectShell[] = [{ id: "p1", title: "web" }];
const snapshot = (seq: number, threads: ThreadShell[], projects = PROJECTS, enrichment = false): ShellItem => ({
  kind: "snapshot",
  snapshotSequence: seq,
  threads,
  archivedThreads: [],
  projects,
  enrichment,
});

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
  run(initialState(), { type: "t3.connection", status: "live" }, { type: "t3.shell", items: [snapshot(10, threads, projects)] }).state;

const labels = (page: Page): string[] => (page.body.kind === "text" ? [] : page.body.items.map((i: Item) => i.label));

describe("home", () => {
  test("a project enrichment refreshes known projects and never drops the others", () => {
    const projects = [{ id: "p1", title: "web" }, { id: "p2", title: "api" }];
    const state = live([thread("a", { projectId: "p1" }), thread("b", { projectId: "p2" })], projects);
    const enriched = run(state, { type: "t3.shell", items: [snapshot(10, [], [{ id: "p2", title: "api" }], true)] }).state;
    const opened = run(enriched, { type: "tap", target: { kind: "thread", threadId: "a" } }).state;
    expect(view(opened).strip?.text).toBe("web: a");
    expect(labels(view(enriched))).toEqual(labels(view(state)));
  });
});
