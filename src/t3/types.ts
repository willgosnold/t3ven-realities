// Minimal hand-written view of the T3 shell stream. Only fields the HUD reads.

export type ThreadId = string;
export type ProjectId = string;
export type RuntimeRequestId = string;

/** A T3 server the deck shows threads from: T3's own environment id for a linked one, `HOME_MACHINE` for the paired one. */
export type MachineId = string;

/** The machine the app paired with: where T-3PO, the digest and the notifier live, and the strip's connection is. */
export const HOME_MACHINE: MachineId = "home";

/** A machine as the deck names it. `label` is what T3 calls it, such as `elitebook`. */
export interface Machine {
  id: MachineId;
  label: string;
}

export type ThreadStatus =
  | "idle"
  | "preparing"
  | "queued"
  | "starting"
  | "running"
  | "waiting"
  | "completed"
  | "interrupted"
  | "failed"
  | "cancelled"
  | "rolled_back";

export type RuntimeRequestKind =
  | "command"
  | "file-read"
  | "file-change"
  | "mcp-elicitation"
  | "permission"
  | "user_input";

export interface PendingRuntimeRequest {
  id: RuntimeRequestId;
  kind: RuntimeRequestKind;
  blocking: boolean;
  /** When the agent asked. A question asked before a snooze does not wake it. */
  createdAt?: string | null;
}

/** A model and its options, as T3 stores one on a thread and takes one in a launch. */
export interface ModelSelection {
  /** The provider instance, such as `claudeAgent` or `codex`. */
  instanceId: string;
  /** The model's slug, such as `claude-opus-5-5`. */
  model: string;
  options?: { id: string; value: string | boolean }[];
}

export interface ThreadShell {
  id: ThreadId;
  projectId: ProjectId;
  title: string;
  status: ThreadStatus;
  pendingRuntimeRequest: PendingRuntimeRequest | null;
  lastError: string | null;
  updatedAt: string;
  settledAt: string | null;
  settledOverride: "settled" | "active" | null;
  archivedAt: string | null;
  parentThreadId: ThreadId | null;
  // Optional only so older hand-built shells still type-check. The decoder always sets them.
  /** When the operator last opened the thread, here or in T3 Code. */
  lastVisitedAt?: string | null;
  /** Finished or failed since the operator last opened it, by T3 Code's own rule. */
  unseen?: Unseen | null;
  /** The latest run, which a suggestion must come from to still apply. */
  latestRunId?: RunId | null;
  /** When the latest run started. For a working thread, how long it has been at it. */
  latestRunStartedAt?: string | null;
  /** When the latest run ended, null while it runs. */
  latestRunCompletedAt?: string | null;
  /** When T3 Code wakes the thread from a snooze, and when the operator snoozed it. */
  snoozedUntil?: string | null;
  snoozedAt?: string | null;
  /** When the thread was created. T-3PO's Undo looks for threads made during its latest run. */
  createdAt?: string | null;
  /** The thread's tags, as T3 Code's sidebar shows them. T-3PO is found by its tag. */
  tags?: readonly string[];
  /** The pull request T3 Code's sidebar shows for the thread, if any. */
  pullRequest?: PullRequest | null;
  /** The model the thread's next turn runs on. */
  model?: ModelSelection | null;
  /** The thread's git branch. The ear learns to spell it. */
  branch?: string | null;
  /**
   * The thread this one continues as after T3 moved it to another machine (`handoff.state` is
   * `departed`). The copy left here only reads, so it is no card and no row.
   */
  continuesAs?: ThreadId | null;
  /**
   * Where the thread lives. The kernel sets it on every thread when it merges the machines
   * (`mergeMachines`). Absent only on a shell no machine has named, as in tests.
   */
  machine?: Machine;
}

/** A draft is an open PR that is not ready for review. */
export type PullRequestState = "open" | "draft" | "merged" | "closed";

/** The PR's checks taken together, as T3 Code rolls them up. */
export type ChecksState = "passing" | "failing" | "pending";

export interface PullRequest {
  number: number;
  /** Null until T3 Code has read the PR from its host. */
  state: PullRequestState | null;
  checks: ChecksState | null;
  /** Lines and files the PR changes. Null when T3 Code has not counted them. */
  diff: { additions: number; deletions: number; files: number | null } | null;
}

/** `finished`: the latest run completed after the last visit. `failed`: it failed after it. */
export type Unseen = "finished" | "failed";

/**
 * T3 Code's predicted next message for a thread (Labs: prompt suggestions), from the run that
 * produced it. The server keeps only the latest per thread, in memory.
 */
export interface Suggestion {
  runId: RunId;
  text: string;
}

export interface ProjectShell {
  id: ProjectId;
  title: string;
}

export type ShellItem =
  | { kind: "synchronized" }
  | {
      kind: "snapshot";
      snapshotSequence: number;
      threads: ThreadShell[];
      archivedThreads: ThreadShell[];
      projects: ProjectShell[];
      /** Present on project-enrichment refreshes, which carry no threads. */
      enrichment: boolean;
    }
  | { kind: "project.updated"; sequence: number; project: ProjectShell }
  | { kind: "project.removed"; sequence: number; projectId: ProjectId }
  | { kind: "thread.updated"; sequence: number; location: "active" | "archive"; thread: ThreadShell }
  | { kind: "thread.removed"; sequence: number; location: "active" | "archive"; threadId: ThreadId };

export type ConnectionStatus = "connecting" | "live" | "offline";

/**
 * Why the last try to reach T3 failed: T3 turned the token away, nothing answered at its address,
 * or there was no address to try. `detail` names the address and what came back.
 */
export interface T3Problem {
  kind: "refused" | "unreachable" | "no-address";
  detail: string;
}

/** A client's hold on T3: its status, how long since it was last found or lost, and why it is lost. */
export interface T3Health {
  status: ConnectionStatus;
  forMs: number;
  problem: T3Problem | null;
}

export type ApprovalDecision = "accept" | "acceptForSession" | "acceptAlways" | "decline" | "cancel";

// ---- Thread feed: what one thread's stream says, cut to what a 576x288 HUD can show. ----

export type RunId = string;

export type ActivityState = "running" | "done" | "failed";

/** One line of the ticker: `Run: pnpm test`, `Edit model.ts`. ASCII. */
export interface Activity {
  id: string;
  label: string;
  state: ActivityState;
}

export interface QuestionOption {
  label: string;
  /** What to send back for this option. */
  value: string;
  description: string;
}

export interface Question {
  id: string;
  header: string;
  question: string;
  options: QuestionOption[];
  multiSelect: boolean;
  allowCustomAnswer: boolean;
}

export type PendingRequest =
  | {
      kind: "approval";
      id: RuntimeRequestId;
      requestKind: RuntimeRequestKind;
      /** The full command for a command approval. */
      command: string | null;
      /** The file path for a file approval. */
      file: string | null;
      /** The first lines of the change, when the provider sent them before approval. */
      preview: string[];
      /** The provider's one-line summary, such as the file name. */
      prompt: string | null;
      decisions: ApprovalDecision[];
    }
  | { kind: "question"; id: RuntimeRequestId; questions: Question[] }
  /** A request the glasses cannot answer, such as a sign-in. */
  | { kind: "other"; id: RuntimeRequestId; requestKind: string };

/** A thread's latest run that left the queue: what the operator asked, and what the agent last said. */
export interface LastTurn {
  runId: RunId;
  status: Exclude<ThreadStatus, "idle">;
  /** The message that asked for the run, or null when it fell outside the window read. */
  request: string | null;
  /** The latest assistant message after that request, or null when there is none. */
  reply: string | null;
}

export interface FeedReply {
  messageId: string;
  text: string;
  streaming: boolean;
  createdAt: string;
  /**
   * History another machine's T3 handed over with a moved thread: no run here wrote it, and its
   * time is that machine's clock. Any reply from a run here is newer, whatever the times say.
   */
  imported?: true;
}

// Decoded stream records. The reducer keeps these; screens read the ThreadFeed fields above them.

export interface RunRecord {
  id: RunId;
  ordinal: number;
  status: Exclude<ThreadStatus, "idle">;
  /** The message that asked for this run. */
  userMessageId: string;
}

export interface MessageRecord {
  id: string;
  role: "user" | "assistant" | "system";
  text: string;
  streaming: boolean;
  createdAt: string;
  /** Run-less history from a moved thread (`runId: null`), stamped with the other machine's clock. */
  imported: boolean;
}

export interface RequestRecord {
  id: RuntimeRequestId;
  kind: string;
  pending: boolean;
  /** The provider's id for the tool call this request gates. */
  nativeId: string | null;
  createdAt: string;
}

/** A tool call or other work item, with what an approval card needs. */
export interface ToolRecord {
  id: string;
  ordinal: number;
  nativeId: string | null;
  activity: Activity;
  command: string | null;
  file: string | null;
  preview: string[];
  /** Set on the operator's own messages, with how the server took them. */
  messageId: string | null;
  delivery: Delivery | null;
}

/** What became of a sent message: it joined the running turn, began a turn, or waits in the queue. */
export type Delivery = "steered" | "started" | "queued";

export type PromptRecord =
  | { kind: "approval"; requestId: RuntimeRequestId; prompt: string | null; decisions: ApprovalDecision[] }
  | { kind: "question"; requestId: RuntimeRequestId; questions: Question[] };

export type TurnRecord = ({ kind: "tool" } & ToolRecord) | PromptRecord;

/** One message of the conversation, as the Thread screen's reader keeps it. Not folded: the screen folds. */
export interface Said {
  /** The message id, which a reply's `messageId` and a text delta's `id` share. */
  id: string;
  /** `you`: the operator's own words. `sent`: words another agent sent the thread. `agent`: the agent's. */
  by: "you" | "sent" | "agent";
  text: string;
  /** The run that wrote or answered it. Null: history a moved thread brought, which no run here wrote. */
  runId: string | null;
  /** When it was written, ISO. */
  at: string;
}

/** One page of a thread's conversation older than what is held, from T3's history read. */
export interface HistoryPage {
  /** Oldest first. */
  said: Said[];
  /** T3's cursor for the page before this one. Null: this page reaches the first message. */
  older: string | null;
}

export type ThreadItem =
  | { kind: "synchronized" }
  | {
      kind: "snapshot";
      sequence: number;
      runs: RunRecord[];
      messages: MessageRecord[];
      requests: RequestRecord[];
      turns: TurnRecord[];
      /** The conversation the bounded window holds, oldest first. */
      said: Said[];
      /** T3's cursor for the history before the window. Null: the window reaches the first message. */
      older: string | null;
    }
  | { kind: "run"; sequence: number; run: RunRecord }
  | { kind: "message"; sequence: number; message: MessageRecord }
  | { kind: "request"; sequence: number; request: RequestRecord }
  /** A turn item: work for the ticker and the cards, a message of the conversation, or both. */
  | { kind: "turn"; sequence: number; turn: TurnRecord | null; said: Said | null }
  | { kind: "delta"; sequence: number; messageId: string; offset: number; chunk: string; done: boolean }
  /** An event the feed does not use. It still advances the sequence. */
  | { kind: "skip"; sequence: number };

export interface ThreadFeed {
  threadId: ThreadId;
  /** The last stream sequence applied. */
  sequence: number;
  /** True once the server said the snapshot and backlog are in. */
  synchronized: boolean;
  status: ThreadStatus;
  /** The run in progress, if any. */
  activeRunId: RunId | null;
  /** Messages waiting for their own turn. A stop holds them until the next send. */
  queued: number;
  /** Recent work, newest last. */
  activity: Activity[];
  /** The latest assistant message. Its text grows while it streams. */
  reply: FeedReply | null;
  /** The oldest request waiting on the operator. */
  pending: PendingRequest | null;
  /**
   * The conversation the bounded window holds, oldest first, kept live. A snapshot after a
   * reconnect joins it rather than replacing it, so the part older than the new window stays.
   */
  conversation: Said[];
  /** T3's cursor for the history before `conversation`. Null: it reaches the first message. Opaque. */
  older: string | null;
  /** What the reducer keeps between updates. Screens read the fields above. */
  records: {
    runs: RunRecord[];
    requests: RequestRecord[];
    prompts: PromptRecord[];
    tools: ToolRecord[];
  };
}
