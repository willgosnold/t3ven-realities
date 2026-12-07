// The T3 shell as the HUD sees it: merge stream items, classify threads by what they need.
import type { ProjectId, ProjectShell, RuntimeRequestId, ShellItem, ThreadId, ThreadShell } from "../t3/types.ts";
import { asciiLine, textWidth } from "./text.ts";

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
 * the sort order on Now and the order of the counts in the strip. `news` marks what the operator
 * has not dealt with yet: while any thread is news, the strip cannot say All clear. Failed and
 * finished follow T3 Code's unseen rule, so opening the thread clears them in both places.
 */
const ATTENTION = [
  { glyph: "?", news: true, is: (t: ThreadShell) => t.pendingRuntimeRequest?.kind === "user_input" },
  { glyph: "!", news: true, is: (t: ThreadShell) => pendingApproval(t) !== null },
  { glyph: "x", news: true, is: (t: ThreadShell) => t.unseen === "failed" },
  { glyph: "+", news: true, is: (t: ThreadShell) => t.unseen === "finished" },
  { glyph: ">", news: false, is: (t: ThreadShell) => isWorking(t) },
  { glyph: " ", news: false, is: (_: ThreadShell) => true },
] as const;
export type Attention = (typeof ATTENTION)[number];

export const attention = (t: ThreadShell): Attention => ATTENTION.find((a) => a.is(t))!;

const isWorking = (t: ThreadShell): boolean => BUSY.has(t.status);

function isSettled(t: ThreadShell): boolean {
  if (t.settledOverride === "settled") return true;
  return t.settledOverride !== "active" && t.settledAt !== null;
}

/**
 * When a thread last changed in a way the operator cares about. A busy thread bumps `updatedAt`
 * every few seconds while it works, so it counts from its run's start instead, and the order of
 * working rows holds still until one of them changes class.
 */
const recency = (t: ThreadShell): string => (isWorking(t) ? (t.latestRunStartedAt ?? "") : t.updatedAt);

/** Active top-level threads, attention first, then most recent. */
export function activeThreads(shell: Shell): ThreadShell[] {
  const rank = (t: ThreadShell) => ATTENTION.indexOf(attention(t));
  return [...shell.threads.values()]
    .filter((t) => t.archivedAt === null && t.parentThreadId === null && !isSettled(t))
    .sort((a, b) => rank(a) - rank(b) || recency(b).localeCompare(recency(a)));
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

/** When the thread's run started: T3's own time, else when the HUD saw it start working. */
export const runStart = (t: ThreadShell, seen: ReadonlyMap<ThreadId, string>): string | null =>
  t.latestRunStartedAt ?? seen.get(t.id) ?? null;

const PROJECT_PX = 110;

/**
 * The project's name as a row shows it: whole when it fits in about ten letters, otherwise its
 * first word (`remnant-decomposition` reads `remnant`), otherwise cut. Null when unknown.
 */
export function shortProject(shell: Shell, t: ThreadShell): string | null {
  const title = shell.projects.get(t.projectId)?.title;
  if (!title) return null;
  let name = asciiLine(title);
  if (textWidth(name) <= PROJECT_PX) return name;
  name = name.split(/[-_ .]/)[0] || name;
  while (textWidth(name) > PROJECT_PX) name = name.slice(0, -1);
  return name;
}
