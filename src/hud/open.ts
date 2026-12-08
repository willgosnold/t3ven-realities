// Where a tap on a thread leads. Every screen that lists or shows a thread asks here, so the
// routing lives in one place and screens never decide it by hand.
import type { RuntimeRequestId, ThreadId, ThreadShell } from "../t3/types.ts";
import { notify } from "./notice.ts";
import { activeThreads, pendingApproval, threadName } from "./shell.ts";
import { pop, push, replace, top, type Destination, type Effect, type Screen, type State, type Step } from "./state.ts";

/** The question the thread is asking, unless it was answered here or found gone. */
function asking(state: State, t: ThreadShell): RuntimeRequestId | null {
  const r = t.pendingRuntimeRequest;
  return r?.kind === "user_input" && state.questions.get(r.id) !== null ? r.id : null;
}

const card = (threadId: ThreadId, requestId: RuntimeRequestId): Screen =>
  ({ kind: "question", threadId, requestId, picked: [], full: false });

/** Opening a thread clears its unseen mark in T3 Code too. */
const visit = (t: ThreadShell): Effect => ({ type: "t3.visit", threadId: t.id, at: t.updatedAt });

/** The operator opens a thread from a list: its question if it is asking, else the Thread. */
export function openThread(state: State, threadId: ThreadId): Step | void {
  const t = state.shell.threads.get(threadId);
  if (!t) return;
  const requestId = asking(state, t);
  return { state: push(state, requestId ? card(threadId, requestId) : { kind: "thread", threadId }), effects: [visit(t)] };
}

/** The operator taps while a thread is on screen: what is pending, or else Actions. */
export function tapThread(state: State, threadId: ThreadId): Step | void {
  const t = state.shell.threads.get(threadId);
  if (!t) return;
  const approval = pendingApproval(t);
  const requestId = asking(state, t);
  const next: Screen = approval
    ? { kind: "approve", threadId, requestId: approval.id }
    : requestId
      ? card(threadId, requestId)
      : { kind: "actions", threadId };
  return { state: push(state, next), effects: [] };
}

/** After an answer: the next thread that is asking, or back to where the operator came from. */
export function nextQuestion(state: State, answered: ThreadId): Step {
  const next = activeThreads(state.shell).find((t) => t.id !== answered && asking(state, t));
  return next
    ? { state: replace(state, card(next.id, asking(state, next)!)), effects: [visit(next)] }
    : { state: pop(state), effects: [] };
}

/** Back down the stack to the thread's own screen, after an action taken on it. */
export function backToThread(state: State, threadId: ThreadId): State {
  const onThread = (s: Screen) => s.kind === "thread" && s.threadId === threadId;
  let next = state;
  while (next.nav.length > 1 && !onThread(top(next))) next = pop(next);
  return next;
}

/** Settle or snooze from here: the card leaves the deck at once, before T3 confirms, and the strip says `word`. */
export function putAway(state: State, threadId: ThreadId, effect: Effect, word: string): Step {
  const home: State = { ...state, nav: [state.nav[0]], away: new Set(state.away).add(threadId) };
  return notify({ state: home, effects: [effect] }, word);
}

/** The operator taps `Talk` or `Say it`. The voice screen will take it from here; until then it says so. */
export function talk(state: State, _to: Destination): Step {
  return notify({ state, effects: [] }, "No voice yet");
}

/** Where the words will go, as a screen names it: `web: refactor billing`, or `T-3PO`. */
export function destinationLabel(state: State, to: Destination): string {
  if (to.kind === "t3po") return "T-3PO";
  const t = state.shell.threads.get(to.threadId);
  return t ? threadName(state.shell, t) : "a closed thread";
}
