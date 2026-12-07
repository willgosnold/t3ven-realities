import type {
  PendingRuntimeRequest,
  ProjectShell,
  Reply,
  ShellItem,
  ThreadShell,
  ThreadStatus,
} from "./types.ts";

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, fallback = ""): string => (typeof v === "string" ? v : fallback);
const strOrNull = (v: unknown): string | null => (typeof v === "string" ? v : null);

const STATUSES: ReadonlySet<string> = new Set([
  "idle", "preparing", "queued", "starting", "running", "waiting",
  "completed", "interrupted", "failed", "cancelled", "rolled_back",
]);

function decodePending(v: unknown): PendingRuntimeRequest | null {
  if (!isObj(v) || typeof v.id !== "string") return null;
  return {
    id: v.id,
    kind: str(v.kind) as PendingRuntimeRequest["kind"],
    blocking: v.blocking !== false,
  };
}

export function decodeThread(v: unknown): ThreadShell | null {
  if (!isObj(v) || typeof v.id !== "string") return null;
  const lineage = isObj(v.lineage) ? v.lineage : null;
  const override = v.settledOverride;
  return {
    id: v.id,
    projectId: str(v.projectId),
    title: str(v.title),
    status: (STATUSES.has(str(v.status)) ? v.status : "idle") as ThreadStatus,
    pendingRuntimeRequest: decodePending(v.pendingRuntimeRequest),
    lastError: strOrNull(v.lastError),
    updatedAt: str(v.updatedAt),
    settledAt: strOrNull(v.settledAt),
    settledOverride: override === "settled" || override === "active" ? override : null,
    archivedAt: strOrNull(v.archivedAt),
    parentThreadId: lineage ? strOrNull(lineage.parentThreadId) : null,
  };
}

export function decodeProject(v: unknown): ProjectShell | null {
  if (!isObj(v) || typeof v.id !== "string") return null;
  return { id: v.id, title: str(v.title, v.id) };
}

const threads = (v: unknown): ThreadShell[] =>
  Array.isArray(v) ? v.flatMap((t) => decodeThread(t) ?? []) : [];

/** Returns null for items the HUD does not understand. */
export function decodeShellItem(v: unknown): ShellItem | null {
  if (!isObj(v)) return null;
  const seq = typeof v.sequence === "number" ? v.sequence : 0;
  const location = v.location === "archive" ? "archive" : "active";
  switch (v.kind) {
    case "synchronized":
      return { kind: "synchronized" };
    case "snapshot": {
      if (!isObj(v.snapshot)) return null;
      const s = v.snapshot;
      return {
        kind: "snapshot",
        snapshotSequence: typeof s.snapshotSequence === "number" ? s.snapshotSequence : 0,
        threads: threads(s.threads),
        archivedThreads: threads(s.archivedThreads),
        projects: Array.isArray(s.projects) ? s.projects.flatMap((p) => decodeProject(p) ?? []) : [],
        enrichment: v.resolvedRepositoryIdentityRoots !== undefined,
      };
    }
    case "project.updated": {
      const project = decodeProject(v.project);
      return project ? { kind: "project.updated", sequence: seq, project } : null;
    }
    case "project.removed":
      return typeof v.projectId === "string"
        ? { kind: "project.removed", sequence: seq, projectId: v.projectId }
        : null;
    case "thread.updated": {
      const thread = decodeThread(v.thread);
      return thread ? { kind: "thread.updated", sequence: seq, location, thread } : null;
    }
    case "thread.removed":
      return typeof v.threadId === "string"
        ? { kind: "thread.removed", sequence: seq, location, threadId: v.threadId }
        : null;
    default:
      return null;
  }
}

const REPLY_TYPES = { assistant_message: "assistant", user_message: "user" } as const;

/** The last assistant or user message in a `GET /api/orchestration/threads/:id/transcript` body. */
export function decodeLatestReply(v: unknown): Reply | null {
  const entries = isObj(v) && Array.isArray(v.items) ? v.items : [];
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    const item = isObj(entry) && isObj(entry.item) ? entry.item : null;
    const role = item && REPLY_TYPES[str(item.type) as keyof typeof REPLY_TYPES];
    if (role && str(item.text).trim()) return { role, text: str(item.text) };
  }
  return null;
}
