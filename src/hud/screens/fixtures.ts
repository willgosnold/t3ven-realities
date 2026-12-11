// For tests: threads in each state, a shell, a way to run msgs, and the gestures that open a thread.
import type { ProjectShell, ShellItem, ThreadFeed, ThreadShell } from "../../t3/types.ts";
import { update } from "../loop.ts";
import type { Item, Page } from "../page.ts";
import { deck } from "../shell.ts";
import { initialState, top, type Effect, type Msg, type State } from "../state.ts";

export const T0 = Date.UTC(2026, 0, 1, 12, 0, 0);
export const MIN = 60_000;
export const iso = (ms: number) => new Date(ms).toISOString();

let order = 0;
/** An idle thread in project `web`. Each one made stops a second after the one before. */
export const thread = (id: string, over: Partial<ThreadShell> = {}): ThreadShell => ({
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
export const asking = (id: string, over: Partial<ThreadShell> = {}) =>
  thread(id, { status: "waiting", pendingRuntimeRequest: { id: `q-${id}`, kind: "user_input", blocking: true }, ...over });
export const approving = (id: string) => thread(id, { status: "waiting", pendingRuntimeRequest: { id: `a-${id}`, kind: "command", blocking: true } });
export const failed = (id: string, over: Partial<ThreadShell> = {}) => thread(id, { status: "failed", unseen: "failed", ...over });
export const finished = (id: string, over: Partial<ThreadShell> = {}) => thread(id, { status: "completed", unseen: "finished", ...over });
export const working = (id: string, startedMinAgo: number, over: Partial<ThreadShell> = {}) =>
  thread(id, { status: "running", latestRunStartedAt: iso(T0 - startedMinAgo * MIN), updatedAt: iso(T0), ...over });

const PROJECTS: ProjectShell[] = [
  { id: "web", title: "web" },
  { id: "api", title: "api" },
  { id: "remnant", title: "remnant-decomposition" },
];
export const snapshot = (seq: number, threads: ThreadShell[]): ShellItem => ({
  kind: "snapshot", snapshotSequence: seq, threads, archivedThreads: [], projects: PROJECTS, enrichment: false,
});
let seq = 100;
export const changed = (t: ThreadShell): Msg => ({ type: "t3.shell", items: [{ kind: "thread.updated", sequence: ++seq, location: "active", thread: t }] });
export const clock = (ms: number): Msg => ({ type: "clock", now: ms });

export function run(state: State, ...msgs: Msg[]): { state: State; effects: Effect[] } {
  const effects: Effect[] = [];
  for (const msg of msgs) {
    const step = update(state, msg);
    state = step.state;
    effects.push(...step.effects);
  }
  return { state, effects };
}
/** Connected, the shell holding `threads`, the clock at T0. */
export const live = (threads: ThreadShell[]) =>
  run(initialState(), { type: "t3.connection", status: "live" }, { type: "t3.shell", items: [snapshot(10, threads)] }, clock(T0)).state;

export const items = (page: Page): Item[] => (page.body.kind === "text" ? [] : page.body.items);
export const labels = (page: Page): string[] => items(page).map((i) => i.label);
export const textOf = (page: Page) => (page.body.kind === "text" ? page.body.text : "");
export const tapLabel = (state: State, label: string, view: (s: State) => Page) =>
  run(state, { type: "tap", target: items(view(state)).find((i) => i.label === label)?.target ?? null });

/** A thread's feed as one bounded read returns it, with its latest reply. */
export const readOf = (t: ThreadShell, reply: string): ThreadFeed => ({
  threadId: t.id, sequence: 1, synchronized: true, status: t.status, activeRunId: null, queued: 0, activity: [],
  reply: { messageId: `m-${t.id}`, text: reply, streaming: false, createdAt: t.updatedAt }, pending: null,
  conversation: [], older: null,
  records: { runs: [], requests: [], prompts: [], tools: [] },
});

const down: Msg = { type: "scroll", edge: "bottom" };

/**
 * Opens thread `id` from Now, starting on Now's first card: swipe to its card and tap `Open` or
 * `Answer`, or, for a thread at work, swipe to the base card and pick it from Working.
 */
export function openFromNow(state: State, id: string): Msg[] {
  if (top(state).kind !== "home") throw new Error("openFromNow starts on Now");
  const cards = deck(state);
  const i = cards.findIndex((t) => t.id === id);
  const swipes = (n: number) => Array<Msg>(n).fill(down);
  const tap: Msg = { type: "tap", target: null };
  if (i >= 0) return [...swipes(i), tap, { type: "tap", target: { kind: "card", threadId: id, action: "open" } }];
  return [...swipes(cards.length), tap, { type: "tap", target: { kind: "working" } }, { type: "tap", target: { kind: "thread", threadId: id } }];
}
