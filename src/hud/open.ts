// Where a tap on a thread leads. Every screen that lists or shows a thread asks here, so the
// routing lives in one place and screens never decide it by hand.
import { wakeNames } from "../voice/address.ts";
import { vocabulary } from "../voice/vocabulary.ts";
import type { RuntimeRequestId, ThreadId, ThreadShell } from "../t3/types.ts";
import { notify } from "./notice.ts";
import { activeThreads, attention, pendingApproval, threadName } from "./shell.ts";
import { pop, push, replace, top, type Destination, type Effect, type Msg, type Screen, type State, type Step, type Take } from "./state.ts";

/** Whether the request still waits on the operator: not answered here, and not found gone. */
export const unanswered = (state: State, requestId: RuntimeRequestId): boolean =>
  state.questions.get(requestId) !== null && !state.answered.has(requestId);

/** Marks the request answered here. Its questions stay, for the card's text. */
export const answer = (state: State, requestId: RuntimeRequestId): State => ({ ...state, answered: new Set(state.answered).add(requestId) });

/** The question the thread is asking, unless it was answered here or found gone. */
function asking(state: State, t: ThreadShell): RuntimeRequestId | null {
  const r = t.pendingRuntimeRequest;
  return r?.kind === "user_input" && unanswered(state, r.id) ? r.id : null;
}

const card = (threadId: ThreadId, requestId: RuntimeRequestId): Screen =>
  ({ kind: "question", threadId, requestId, picked: [], full: false });

/**
 * What a screen showing the thread wants so T3 Code counts it as seen, as T3 Code's own client
 * does for the thread on screen: a visit while it is unseen or was never visited. Opening it
 * clears its mark, and so does a run that ends while it is on screen. Never mid-run, when its
 * `updatedAt` moves every second.
 */
export const seeing = (t: ThreadShell): Effect[] =>
  attention(t).glyph !== ">" && (t.unseen || !t.lastVisitedAt) ? [{ type: "t3.visit", threadId: t.id, at: t.updatedAt }] : [];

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
  const questions = r?.kind === "user_input" && unanswered(state, r.id) ? state.questions.get(r.id) : null;
  const q = questions?.length === 1 ? questions[0]! : null;
  return r && q?.allowCustomAnswer ? { kind: "answer", threadId, requestId: r.id, questionId: q.id } : { kind: "thread", threadId };
}

/** Names the operator is likely to say, so the ear spells them right: titles, branches, and what the threads touched. */
function hints(state: State): string[] {
  const threads = activeThreads(state.shell);
  return vocabulary({
    names: [...wakeNames(state.wake), "T-3PO", ...[...state.shell.projects.values()].map((p) => p.title), ...threads.map((t) => t.title)],
    branches: threads.flatMap((t) => (t.branch ? [t.branch] : [])),
    activity: [...state.feeds.values()].flatMap((f) => [...f.records.tools.flatMap((t) => [t.command ?? "", t.file ?? ""]), ...f.activity.map((a) => a.label)]),
  });
}

/** The destination thread's last lines, for the ear's correction. */
function recentLines(state: State, to: Destination): string[] {
  const feed = to.kind === "t3po" ? undefined : state.feeds.get(to.threadId);
  return feed ? [...feed.activity.slice(-12).map((a) => a.label), ...(feed.reply?.text.split("\n").filter((l) => l.trim()).slice(-4) ?? [])] : [];
}

/**
 * Starts listening for words to `to`: a tap on `Talk` or `Say it`, or a hold. Talking again on the
 * voice screen records over what it heard.
 */
/** Starts a take. `by`: the msg that started it; a hold's release then ends it. */
export function talk(state: State, to: Destination, by?: Msg): Step {
  const take: Take = { id: state.takes + 1, to, hints: hints(state), context: recentLines(state, to), held: by?.type === "hold.start", ...(by?.type === "voice.woke" && { woke: true as const }), phase: { kind: "listening", words: "" } };
  const next: State = { ...state, takes: take.id, voice: take };
  const screen: Screen = { kind: "voice", take: take.id };
  return { state: top(state).kind === "voice" ? replace(next, screen) : push(next, screen), effects: [] };
}

/**
 * Shows words the operator did not say, typed words or a row's words too long for it, on the voice
 * screen's confirm page before they go: a tap sends them, a double tap cancels, a hold records over
 * them. `offered`: a row offered them, so they teach no phrase.
 */
export function confirm(state: State, to: Destination, text: string, offered = false): Step {
  const take: Take = { id: state.takes + 1, to, hints: [], ...(offered && { offered: true }), phase: { kind: "heard", text, sendsIn: null } };
  return { state: push({ ...state, takes: take.id, voice: take }, { kind: "voice", take: take.id }), effects: [] };
}

/** Where the words will go, as a screen names it: `web: refactor billing`, or `T-3PO`. */
export function destinationLabel(state: State, to: Destination): string {
  if (to.kind === "t3po") return "T-3PO";
  const t = state.shell.threads.get(to.threadId);
  return t ? threadName(state.shell, t) : "a closed thread";
}
