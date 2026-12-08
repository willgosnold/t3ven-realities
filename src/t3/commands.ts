// Pure builders for every command the glasses send. Each returns the RPC tag and payload;
// `client.run(request)` sends it. Shapes follow packages/contracts/src/orchestrationV2.ts.
import type { ApprovalDecision, ModelSelection, ProjectId, RuntimeRequestId, ThreadId } from "./types.ts";

export interface T3Request {
  tag: "orchestration.dispatchCommand" | "orchestration.launchThread";
  payload: Record<string, unknown>;
}

const newId = () => crypto.randomUUID();
const dispatch = (payload: Record<string, unknown>): T3Request => ({ tag: "orchestration.dispatchCommand", payload });

/**
 * How a message joins a thread. `auto` is T3 Code's Enter key: it steers a running turn when the
 * provider can take it and queues in the gaps (a run still starting, or between turns). `steer`
 * asks for the running turn outright. `queue` waits for the turn to end.
 */
export type SendMode = "auto" | "steer" | "queue";

export interface SendMessageInput {
  threadId: ThreadId;
  text: string;
  mode?: SendMode;
  messageId?: string;
}

export function sendMessage(input: SendMessageInput): T3Request & { messageId: string } {
  const messageId = input.messageId ?? newId();
  const mode = input.mode ?? "auto";
  return {
    ...dispatch({
      type: "message.dispatch",
      commandId: newId(),
      createdBy: "user",
      creationSource: "mobile",
      threadId: input.threadId,
      messageId,
      text: input.text,
      attachments: [],
      ...(mode === "queue" ? {} : { deliveryIntent: mode }),
      dispatchMode: mode === "queue" ? { type: "queue_after_active" } : { type: "start_immediately" },
    }),
    messageId,
  };
}

/** Stops the thread's work, as T3 Code's Stop button does. Queued messages stay, held. */
export function interrupt(threadId: ThreadId): T3Request {
  return dispatch({ type: "thread.stop", commandId: newId(), threadId });
}

export function respondToApproval(threadId: ThreadId, requestId: RuntimeRequestId, decision: ApprovalDecision): T3Request {
  return dispatch({ type: "runtime-request.respond", commandId: newId(), threadId, requestId, decision });
}

/**
 * Answers a question request. Keys are question ids. A value is an option's `value`, free text,
 * or a list of option values for a multi-select question.
 */
export function answerQuestion(
  threadId: ThreadId,
  requestId: RuntimeRequestId,
  answers: Record<string, string | string[]>,
): T3Request {
  return dispatch({ type: "runtime-request.respond", commandId: newId(), threadId, requestId, answers });
}

export type RuntimeMode = "approval-required" | "auto-accept-edits" | "auto" | "full-access";

export interface LaunchThreadInput {
  projectId: ProjectId;
  title: string;
  text: string;
  model: ModelSelection;
  runtimeMode: RuntimeMode;
  /** A new git worktree from this ref (`origin/main`, `HEAD`). Absent runs in the project root. */
  worktree?: { baseRef: string; branch?: string };
  plan?: boolean;
}

export function launchThread(input: LaunchThreadInput): T3Request {
  const workspaceStrategy = input.worktree
    ? { type: "worktree", baseRef: input.worktree.baseRef, ...(input.worktree.branch ? { branch: input.worktree.branch } : {}) }
    : { type: "root" };
  return {
    tag: "orchestration.launchThread",
    payload: {
      commandId: newId(),
      creationSource: "mobile",
      projectId: input.projectId,
      title: input.title,
      modelSelection: input.model,
      runtimeMode: input.runtimeMode,
      interactionMode: input.plan ? "plan" : "default",
      workspaceStrategy,
      initialMessage: { text: input.text, attachments: [] },
    },
  };
}

export function settleThread(threadId: ThreadId): T3Request {
  return dispatch({ type: "thread.settle", commandId: newId(), threadId });
}

/** Hides the thread until `snoozedUntil`, as T3 Code's sidebar Snooze does. A new question or failure wakes it sooner. */
export function snoozeThread(threadId: ThreadId, snoozedUntil: string): T3Request {
  return dispatch({ type: "thread.snooze", commandId: newId(), threadId, snoozedUntil });
}

export function archiveThread(threadId: ThreadId): T3Request {
  return dispatch({ type: "thread.archive", commandId: newId(), threadId });
}

/**
 * Records that the operator opened the thread, which clears its unseen mark in T3 Code too.
 * `visitedAt` is the thread shell's `updatedAt`, as the web client sends it.
 */
export function markVisited(threadId: ThreadId, visitedAt: string): T3Request {
  return dispatch({ type: "thread.visit", commandId: newId(), threadId, visitedAt, opened: true });
}

export function markUnread(threadId: ThreadId): T3Request {
  return dispatch({ type: "thread.mark-unread", commandId: newId(), threadId });
}

/**
 * Puts a thread on another model from its next turn, keeping its context, as T3 Code's model
 * picker does (shared/model.ts modelSelectionCommandType): the same provider takes
 * `thread.model-selection.set`, another provider `provider.switch`.
 */
export function setModel(threadId: ThreadId, currentInstanceId: string, model: ModelSelection): T3Request {
  const type = currentInstanceId === model.instanceId ? "thread.model-selection.set" : "provider.switch";
  return dispatch({ type, commandId: newId(), threadId, modelSelection: model });
}
