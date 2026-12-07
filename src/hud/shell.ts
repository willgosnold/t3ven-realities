// The T3 shell as the HUD sees it: merge stream items, classify threads by what they need.
import type { ProjectId, ProjectShell, RuntimeRequestId, ShellItem, ThreadId, ThreadShell } from "../t3/types.ts";

export interface Shell {
  /** Sequence of the last authoritative snapshot. Events at or below it are stale. */
  sequence: number;
  threads: Map<ThreadId, ThreadShell>;
  projects: Map<ProjectId, ProjectShell>;
}

export const emptyShell = (): Shell => ({ sequence: -1, threads: new Map(), projects: new Map() });

export function applyShellItems(shell: Shell, items: readonly ShellItem[]): Shell {
  let next = shell;
  for (const item of items) next = applyOne(next, item);
  return next;
}

function applyOne(shell: Shell, item: ShellItem): Shell {
  switch (item.kind) {
    case "synchronized":
      return shell;
    case "snapshot":
      // An enrichment carries only the projects whose repository identity it refreshed, and
      // T3 Code's mergeShellSnapshotProjects never adds, drops or renames a project from one.
      if (item.enrichment) return shell;
      return {
        sequence: item.snapshotSequence,
        threads: new Map(item.threads.map((t) => [t.id, t])),
        projects: new Map(item.projects.map((p) => [p.id, p])),
      };
    case "project.updated":
      if (item.sequence <= shell.sequence) return shell;
      return { ...shell, projects: new Map(shell.projects).set(item.project.id, item.project) };
    case "project.removed": {
      if (item.sequence <= shell.sequence) return shell;
      const projects = new Map(shell.projects);
      projects.delete(item.projectId);
      return { ...shell, projects };
    }
    case "thread.updated": {
      if (item.sequence <= shell.sequence) return shell;
      const threads = new Map(shell.threads);
      if (item.location === "archive") threads.delete(item.thread.id);
      else threads.set(item.thread.id, item.thread);
      return { ...shell, threads };
    }
    case "thread.removed": {
      if (item.sequence <= shell.sequence) return shell;
      const threads = new Map(shell.threads);
      threads.delete(item.threadId);
      return { ...shell, threads };
    }
  }
}

const APPROVAL_KINDS = new Set(["command", "file-read", "file-change", "mcp-elicitation", "permission"]);
const BUSY = new Set(["preparing", "queued", "starting", "running", "waiting"]);

/** The pending request the operator can allow or deny, if any. */
export function pendingApproval(t: ThreadShell): { id: RuntimeRequestId; kind: string } | null {
  const r = t.pendingRuntimeRequest;
  return r && APPROVAL_KINDS.has(r.kind) ? { id: r.id, kind: r.kind } : null;
}

/**
 * Attention classes, most urgent first. A thread takes the first row it matches. The row order is
 * the sort order on Now and the order of the counts in the strip. Add a class by adding a row.
 */
const ATTENTION = [
  { glyph: "?", needsOperator: true, is: (t: ThreadShell) => t.pendingRuntimeRequest?.kind === "user_input" },
  { glyph: "!", needsOperator: true, is: (t: ThreadShell) => pendingApproval(t) !== null },
  { glyph: "x", needsOperator: true, is: (t: ThreadShell) => t.status === "failed" },
  { glyph: ">", needsOperator: false, is: (t: ThreadShell) => BUSY.has(t.status) },
  { glyph: " ", needsOperator: false, is: (_: ThreadShell) => true },
] as const;
export type Attention = (typeof ATTENTION)[number];

export const attention = (t: ThreadShell): Attention => ATTENTION.find((a) => a.is(t))!;

function isSettled(t: ThreadShell): boolean {
  if (t.settledOverride === "settled") return true;
  return t.settledOverride !== "active" && t.settledAt !== null;
}

/** Active top-level threads, attention first, then most recently updated. */
export function activeThreads(shell: Shell): ThreadShell[] {
  const rank = (t: ThreadShell) => ATTENTION.indexOf(attention(t));
  return [...shell.threads.values()]
    .filter((t) => t.archivedAt === null && t.parentThreadId === null && !isSettled(t))
    .sort((a, b) => rank(a) - rank(b) || b.updatedAt.localeCompare(a.updatedAt));
}

/** How many active threads fall in each attention class, in table order. */
export function attentionCounts(shell: Shell): { class: Attention; count: number }[] {
  const threads = activeThreads(shell);
  return ATTENTION.map((a) => ({ class: a, count: threads.filter((t) => attention(t) === a).length }));
}

/** `project: title`, or the title alone when the project is unknown. */
export function threadName(shell: Shell, t: ThreadShell): string {
  const project = shell.projects.get(t.projectId)?.title;
  return project ? `${project}: ${t.title}` : t.title;
}
