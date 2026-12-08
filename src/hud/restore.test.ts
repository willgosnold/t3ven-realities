import { expect, test } from "bun:test";
import type { ThreadShell } from "../t3/types.ts";
import { update } from "./loop.ts";
import { initialState, top, type Screen, type State } from "./state.ts";

/** Now, whichever card it holds. */
const HOME = expect.objectContaining({ kind: "home" });

const thread = (id: string, over: Partial<ThreadShell> = {}): ThreadShell => ({
  id,
  projectId: "p1",
  title: id,
  status: "idle",
  pendingRuntimeRequest: null,
  lastError: null,
  updatedAt: "2026-01-01T00:00:00.000Z",
  settledAt: null,
  settledOverride: null,
  archivedAt: null,
  parentThreadId: null,
  unseen: null,
  ...over,
});

function live(...threads: ThreadShell[]): State {
  const items = [{ kind: "snapshot" as const, snapshotSequence: 1, threads, archivedThreads: [], projects: [], enrichment: false }];
  const connected = update(initialState(), { type: "t3.connection", status: "live" }).state;
  return update(connected, { type: "t3.shell", items }).state;
}

const restore = (state: State, screens: Screen[]) => update(state, { type: "nav.restore", screens });

test("puts the operator back on the screen they left, and subscribes to what it shows", () => {
  const step = restore(live(thread("a")), [{ kind: "thread", threadId: "a" }]);
  expect(step.state.nav).toEqual([HOME, { kind: "thread", threadId: "a" }]);
  expect(step.effects).toContainEqual({ type: "t3.subscribeThread", threadId: "a" });
});

test("stops below the first screen whose thread is gone", () => {
  const screens: Screen[] = [
    { kind: "thread", threadId: "a" },
    { kind: "thread", threadId: "gone" },
    { kind: "thread", threadId: "a" },
  ];
  expect(restore(live(thread("a")), screens).state.nav).toEqual([HOME, { kind: "thread", threadId: "a" }]);
  expect(restore(live(thread("a")), screens.slice(1)).state.nav).toEqual([HOME]);
});

test("drops an approval that was answered while the app was away", () => {
  const pending = { id: "req1", kind: "command", blocking: true } as const;
  const screens: Screen[] = [
    { kind: "thread", threadId: "a" },
    { kind: "approve", threadId: "a", requestId: "req1" },
  ];
  expect(restore(live(thread("a", { pendingRuntimeRequest: pending })), screens).state.nav).toHaveLength(3);
  expect(restore(live(thread("a")), screens).state.nav).toEqual([HOME, { kind: "thread", threadId: "a" }]);
});

test("drops a question card whose question was answered or withdrawn while the app was away", () => {
  const asking = { id: "q1", kind: "user_input", blocking: true } as const;
  const card: Screen = { kind: "question", threadId: "a", requestId: "q1", picked: [], full: false };
  expect(top(restore(live(thread("a", { pendingRuntimeRequest: asking })), [card]).state)).toEqual(card);
  expect(restore(live(thread("a")), [card]).state.nav).toEqual([HOME]);
});
