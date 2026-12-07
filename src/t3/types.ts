// Minimal hand-written view of the T3 shell stream. Only fields the HUD reads.

export type ThreadId = string;
export type ProjectId = string;
export type RuntimeRequestId = string;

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
}

/** The newest message in a thread's transcript. The shell never carries message text. */
export interface Reply {
  role: "assistant" | "user";
  text: string;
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

export type ApprovalDecision = "accept" | "acceptForSession" | "decline";
