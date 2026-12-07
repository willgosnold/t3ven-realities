// Where a tap on a thread leads. Every screen that lists or shows a thread asks here, so the
// routing lives in one place and screens never decide it by hand.
import type { ThreadId } from "../t3/types.ts";
import { pendingApproval } from "./shell.ts";
import { push, type State, type Step } from "./state.ts";

/** The operator opens a thread from a list. */
export function openThread(state: State, threadId: ThreadId): Step | void {
  if (!state.shell.threads.has(threadId)) return;
  return { state: push(state, { kind: "thread", threadId }), effects: [] };
}

/** The operator taps while a thread is on screen. */
export function tapThread(state: State, threadId: ThreadId): Step | void {
  const thread = state.shell.threads.get(threadId);
  const approval = thread && pendingApproval(thread);
  if (!approval) return;
  return { state: push(state, { kind: "approve", threadId, requestId: approval.id }), effects: [] };
}
