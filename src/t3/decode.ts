import type {
  ChecksState,
  ModelSelection,
  Unseen,
  PendingRuntimeRequest,
  PullRequest,
  PullRequestState,
  ProjectShell,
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
    createdAt: strOrNull(v.createdAt),
  };
}

const TERMINAL: ReadonlySet<string> = new Set(["completed", "interrupted", "failed", "cancelled", "rolled_back"]);
const ms = (iso: string | null): number => (iso ? Date.parse(iso) : Number.NaN);

/**
 * T3 Code's sidebar rule (client-runtime threadStatus.hasUnseenCompletion and
 * threadSettled.hasUnseenRunFailure): a failed latest run is unseen until a visit after it; a
 * completed one is unseen when the thread was visited before and the run completed after that.
 * Interrupted and cancelled runs never count.
 */
function unseenOf(v: Obj, status: ThreadStatus, lastVisitedAt: string | null): Unseen | null {
  if (typeof v.latestRunId !== "string") return null;
  const runStatus = status === "idle" ? "completed" : status;
  const completedAt =
    v.latestRunCompletedAt === undefined
      ? status === "idle" || TERMINAL.has(status) ? str(v.updatedAt) || null : null
      : strOrNull(v.latestRunCompletedAt);
  const visited = ms(lastVisitedAt);
  if (runStatus === "failed") {
    const failedAt = ms(completedAt ?? strOrNull(v.latestRunStartedAt) ?? strOrNull(v.latestRunRequestedAt));
    return !lastVisitedAt || Number.isNaN(failedAt) || Number.isNaN(visited) || failedAt > visited ? "failed" : null;
  }
  if (!completedAt || runStatus === "interrupted" || runStatus === "cancelled" || !lastVisitedAt) return null;
  const done = ms(completedAt);
  if (Number.isNaN(done)) return null;
  return Number.isNaN(visited) || done > visited ? "finished" : null;
}

const count = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);
const CHECKS: ReadonlySet<string> = new Set(["passing", "failing", "pending"]);

function decodeLink(v: unknown): PullRequest | null {
  if (!isObj(v) || !count(v.number)) return null;
  const s = isObj(v.snapshot) ? v.snapshot : null;
  const known = s?.state === "open" || s?.state === "merged" || s?.state === "closed";
  const additions = count(s?.additions);
  const deletions = count(s?.deletions);
  return {
    number: v.number as number,
    state: !known ? null : s.state === "open" && s.isDraft === true ? "draft" : (s.state as PullRequestState),
    checks: CHECKS.has(str(s?.checksState)) ? (s!.checksState as ChecksState) : null,
    diff: additions === null || deletions === null ? null : { additions, deletions, files: count(s?.changedFiles) },
  };
}

const timeOf = (v: Obj, ...keys: string[]): number => {
  for (const k of keys) {
    const t = Date.parse(str(v[k]));
    if (!Number.isNaN(t)) return t;
  }
  return 0;
};

/**
 * The PR T3 Code's sidebar shows for a thread (source-control-core resolveThreadCurrentPullRequest,
 * then the branch's PR): the one open link, else the open link linked last, else the link
 * updated last. Links the operator dismissed do not count. Servers that send no `pullRequests`
 * fall back to `linkedPullRequest`, which carries only a number.
 */
function currentPullRequest(v: Obj): PullRequest | null {
  if (!Array.isArray(v.pullRequests)) return decodeLink(v.linkedPullRequest) ?? decodeLink(v.branchPullRequest);
  const links = v.pullRequests.filter((l): l is Obj => isObj(l) && l.source !== "stack-dismissed" && decodeLink(l) !== null);
  const isOpen = (l: Obj) => !isObj(l.snapshot) || l.snapshot.state === "open";
  const open = links.filter(isOpen);
  const newest = (ls: Obj[], at: (l: Obj) => number) => ls.reduce<Obj | null>((best, l) => (best && at(best) >= at(l) ? best : l), null);
  const pick = open.length
    ? newest(open, (l) => timeOf(l, "linkedAt"))
    : newest(links, (l) => (isObj(l.snapshot) ? timeOf(l.snapshot, "updatedAt") : 0) || timeOf(l, "linkedAt"));
  return pick ? decodeLink(pick) : decodeLink(v.branchPullRequest);
}

/** A thread's `modelSelection`. Option values that are neither text nor a flag are dropped. */
export function decodeModelSelection(v: unknown): ModelSelection | null {
  if (!isObj(v) || typeof v.model !== "string") return null;
  const instanceId = str(v.instanceId) || str(v.provider);
  if (!instanceId) return null;
  const options = Array.isArray(v.options)
    ? v.options.flatMap((o) => (isObj(o) && typeof o.id === "string" && (typeof o.value === "string" || typeof o.value === "boolean") ? [{ id: o.id, value: o.value }] : []))
    : isObj(v.options)
      ? Object.entries(v.options).flatMap(([id, value]) => (typeof value === "string" || typeof value === "boolean" ? [{ id, value }] : []))
      : [];
  return { instanceId, model: v.model, ...(options.length ? { options } : {}) };
}

export function decodeThread(v: unknown): ThreadShell | null {
  if (!isObj(v) || typeof v.id !== "string") return null;
  const lineage = isObj(v.lineage) ? v.lineage : null;
  const override = v.settledOverride;
  const status = (STATUSES.has(str(v.status)) ? v.status : "idle") as ThreadStatus;
  const lastVisitedAt = strOrNull(v.lastVisitedAt);
  return {
    id: v.id,
    projectId: str(v.projectId),
    title: str(v.title),
    status,
    pendingRuntimeRequest: decodePending(v.pendingRuntimeRequest),
    lastError: strOrNull(v.lastError),
    updatedAt: str(v.updatedAt),
    settledAt: strOrNull(v.settledAt),
    settledOverride: override === "settled" || override === "active" ? override : null,
    archivedAt: strOrNull(v.archivedAt),
    parentThreadId: lineage ? strOrNull(lineage.parentThreadId) : null,
    lastVisitedAt,
    unseen: unseenOf(v, status, lastVisitedAt),
    latestRunId: strOrNull(v.latestRunId),
    latestRunStartedAt: strOrNull(v.latestRunStartedAt),
    latestRunCompletedAt: strOrNull(v.latestRunCompletedAt),
    snoozedUntil: strOrNull(v.snoozedUntil),
    snoozedAt: strOrNull(v.snoozedAt),
    createdAt: strOrNull(v.createdAt),
    tags: Array.isArray(v.tags) ? v.tags.filter((tag): tag is string => typeof tag === "string") : [],
    pullRequest: currentPullRequest(v),
    model: decodeModelSelection(v.modelSelection),
    branch: strOrNull(v.branch),
  };
}

export function decodeProject(v: unknown): ProjectShell | null {
  if (!isObj(v) || typeof v.id !== "string") return null;
  return { id: v.id, title: str(v.title, v.id) };
}

/**
 * A thread that moved to another machine: it continues there and only reads here, so it is not
 * one of this machine's threads. The copy there is.
 */
const departed = (v: unknown): boolean => isObj(v) && isObj(v.handoff) && v.handoff.state === "departed";

const threads = (v: unknown): ThreadShell[] =>
  Array.isArray(v) ? v.flatMap((t) => (departed(t) ? [] : (decodeThread(t) ?? []))) : [];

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
      if (departed(v.thread) && isObj(v.thread) && typeof v.thread.id === "string") return { kind: "thread.removed", sequence: seq, location, threadId: v.thread.id };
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
