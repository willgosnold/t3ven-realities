// Where a tap on a thread leads. Every screen that lists or shows a thread asks here, so the
// routing lives in one place and screens never decide it by hand.
import { MAX_HINT_LENGTH, MAX_HINTS } from "../voice/protocol.ts";
import type { RuntimeRequestId, ThreadId, ThreadShell } from "../t3/types.ts";
import { notify } from "./notice.ts";
import { activeThreads, pendingApproval, threadName } from "./shell.ts";
import { pop, push, replace, top, type Destination, type Effect, type Screen, type State, type Step, type Take } from "./state.ts";

/** The question the thread is asking, unless it was answered here or found gone. */
function asking(state: State, t: ThreadShell): RuntimeRequestId | null {
  const r = t.pendingRuntimeRequest;
  return r?.kind === "user_input" && state.questions.get(r.id) !== null ? r.id : null;
}

const card = (threadId: ThreadId, requestId: RuntimeRequestId): Screen =>
  ({ kind: "question", threadId, requestId, picked: [], full: false });

const RUNNING: ReadonlySet<string> = new Set(["preparing", "queued", "starting", "running"]);

/**
 * What a screen showing the thread wants so T3 Code counts it as seen, as T3 Code's own client
 * does for the thread on screen: a visit while it is unseen or was never visited. Opening it
 * clears its mark, and so does a run that ends while it is on screen. Never mid-run, when its
 * `updatedAt` moves every second.
 */
export const seeing = (t: ThreadShell): Effect[] =>
  !RUNNING.has(t.status) && (t.unseen || !t.lastVisitedAt) ? [{ type: "t3.visit", threadId: t.id, at: t.updatedAt }] : [];

/** The operator opens a thread from a list: its question if it is asking, else the Thread. */
export function openThread(state: State, threadId: ThreadId): Step | void {
  const t = state.shell.threads.get(threadId);
  if (!t) return;
  const requestId = asking(state, t);
  return { state: push(state, requestId ? card(threadId, requestId) : { kind: "thread", threadId }), effects: [] };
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
    ? { state: replace(state, card(next.id, asking(state, next)!)), effects: [] }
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

/** Words for a thread: the answer to its question when it asks one that takes words, else a message. */
export function talkTo(state: State, threadId: ThreadId): Destination {
  const r = state.shell.threads.get(threadId)?.pendingRuntimeRequest;
  const questions = r?.kind === "user_input" ? state.questions.get(r.id) : null;
  const q = questions?.length === 1 ? questions[0]! : null;
  return r && q?.allowCustomAnswer ? { kind: "answer", threadId, requestId: r.id, questionId: q.id } : { kind: "thread", threadId };
}

/** Names the operator is likely to say, so the ear spells them right. */
function hints(state: State): string[] {
  const names = ["T-3PO", ...[...state.shell.projects.values()].map((p) => p.title), ...activeThreads(state.shell).map((t) => t.title)];
  return [...new Set(names.map((n) => n.trim()).filter((n) => n && n.length <= MAX_HINT_LENGTH))].slice(0, MAX_HINTS);
}

/**
 * Starts listening for words to `to`: a tap on `Talk` or `Say it`, or a hold. Talking again on the
 * voice screen records over what it heard.
 */
export function talk(state: State, to: Destination): Step {
  const take: Take = { id: state.takes + 1, to, hints: hints(state), phase: { kind: "listening", words: "" } };
  const next: State = { ...state, takes: take.id, voice: take };
  const screen: Screen = { kind: "voice", take: take.id };
  return { state: top(state).kind === "voice" ? replace(next, screen) : push(next, screen), effects: [] };
}

/**
 * Shows words the operator did not say, such as a suggestion too long for its row, on the voice
 * screen's confirm page before they go: a tap sends them, a double tap cancels, a hold records over them.
 */
export function confirm(state: State, to: Destination, text: string): Step {
  const take: Take = { id: state.takes + 1, to, hints: [], phase: { kind: "heard", text, sendsIn: null } };
  return { state: push({ ...state, takes: take.id, voice: take }, { kind: "voice", take: take.id }), effects: [] };
}

/** Where the words will go, as a screen names it: `web: refactor billing`, or `T-3PO`. */
export function destinationLabel(state: State, to: Destination): string {
  if (to.kind === "t3po") return "T-3PO";
  const t = state.shell.threads.get(to.threadId);
  return t ? threadName(state.shell, t) : "a closed thread";
}
