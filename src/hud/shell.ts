// The T3 shell as the HUD sees it: merge stream items, classify threads by what they need.
import { HOME_MACHINE, type Machine, type MachineId, type ProjectId, type ProjectShell, type RuntimeRequestId, type ShellItem, type ThreadId, type ThreadShell } from "../t3/types.ts";
import { T3PO_NAME } from "../t3po/t3po.ts";
import type { State } from "./state.ts";
import { asciiLine, fitWidth, textWidth } from "./text.ts";

export interface Shell {
  /** Sequence of the last authoritative snapshot. Events at or below it are stale. */
  sequence: number;
  threads: Map<ThreadId, ThreadShell>;
  projects: Map<ProjectId, ProjectShell>;
}

export const emptyShell = (): Shell => ({ sequence: -1, threads: new Map(), projects: new Map() });

/** Each machine's own shell as its server streams it, by machine. A machine asleep has no entry. */
export type Machines = ReadonlyMap<MachineId, { machine: Machine; shell: Shell }>;

/**
 * The one shell the screens read: every machine's threads and projects, each thread carrying its
 * machine, however many machines there are. The sequence is home's, so Now waits for the paired
 * server as before.
 */
export function mergeMachines(machines: Machines): Shell {
  const home = machines.get(HOME_MACHINE)?.shell ?? emptyShell();
  const threads = new Map<ThreadId, ThreadShell>();
  const projects = new Map(home.projects);
  for (const { machine, shell } of machines.values()) {
    for (const t of shell.threads.values()) threads.set(t.id, { ...t, machine });
    if (machine.id !== HOME_MACHINE) for (const p of shell.projects.values()) projects.set(p.id, p);
  }
  return { sequence: home.sequence, threads, projects };
}

/**
 * Threads T3 moved to another machine, from the copy's id to its continuation's, where the deck
 * holds both. T3 gives the continuation a new id (`thread:import:...`) and marks the copy it
 * leaves `departed`, so a screen on the copy follows the move with this.
 */
export function moves(shell: Shell): Map<ThreadId, ThreadId> {
  const moved = new Map<ThreadId, ThreadId>();
  for (const t of shell.threads.values()) if (t.continuesAs && shell.threads.has(t.continuesAs)) moved.set(t.id, t.continuesAs);
  return moved;
}

/** T3 Code's own test for a thread that arrived here by a move (`isMovedThreadId`). */
const movedHere = (t: ThreadShell) => t.id.startsWith("thread:import:");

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
 * the order of the deck on Now. Every class but working is a card there. Failed and finished
 * follow T3 Code's unseen rule, so opening the thread clears them in both places.
 */
const ATTENTION = [
  { glyph: "?", is: (t: ThreadShell) => t.pendingRuntimeRequest?.kind === "user_input" },
  { glyph: "!", is: (t: ThreadShell) => pendingApproval(t) !== null },
  { glyph: "x", is: (t: ThreadShell) => t.unseen === "failed" },
  { glyph: "+", is: (t: ThreadShell) => t.unseen === "finished" },
  { glyph: ">", is: (t: ThreadShell) => isWorking(t) },
  { glyph: " ", is: (_: ThreadShell) => true },
] as const;
export type Attention = (typeof ATTENTION)[number];

export const attention = (t: ThreadShell): Attention => ATTENTION.find((a) => a.is(t))!;

/** Whether the thread has a run going or waiting on something. */
export const isWorking = (t: ThreadShell): boolean => BUSY.has(t.status);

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

const rank = (t: ThreadShell) => ATTENTION.indexOf(attention(t));
/**
 * A thread the operator can act on. Not the copy a move left behind, which only reads, nor a moved
 * thread before its first run here: it arrives idle and starts its continuation a moment later,
 * so for that moment it is the same thread as the copy still on its old machine.
 */
const isActive = (t: ThreadShell) =>
  t.archivedAt === null && t.parentThreadId === null && !isSettled(t) && !t.continuesAs && !(movedHere(t) && !t.latestRunId);

/** Active top-level threads, attention first, then most recent. */
export function activeThreads(shell: Shell): ThreadShell[] {
  return [...shell.threads.values()].filter(isActive).sort((a, b) => rank(a) - rank(b) || recency(b).localeCompare(recency(a)));
}

/** Active threads at work, the newest run first. */
export const workingThreads = (shell: Shell): ThreadShell[] => activeThreads(shell).filter((t) => attention(t).glyph === ">");

const ms = (iso: string | null | undefined) => (iso ? Date.parse(iso) : Number.NaN);

/**
 * T3 Code's snooze rule (server ThreadSettlementService.isSnoozed, client effectiveSnoozed): hidden
 * until `snoozedUntil`, unless the thread raised its hand since: an approval, a question asked
 * after the snooze, or a run that failed after it. A finish never wakes it.
 */
export function isSnoozed(t: ThreadShell, now: number): boolean {
  if (!(ms(t.snoozedUntil) > now)) return false;
  const at = ms(t.snoozedAt);
  const request = t.pendingRuntimeRequest;
  if (request && (request.kind !== "user_input" || Number.isNaN(at) || !(ms(request.createdAt) <= at))) return false;
  return !(t.status === "failed" && (Number.isNaN(at) || ms(t.latestRunCompletedAt) > at));
}

/** When the thread stopped to wait for the operator: the request it raised, else the end of its run. */
export const stoppedAt = (t: ThreadShell): string => t.pendingRuntimeRequest?.createdAt ?? t.latestRunCompletedAt ?? t.updatedAt;

/** Whether T3 says the thread waits for the operator: active, stopped, and not snoozed at `now`. */
export const waits = (t: ThreadShell, now: number): boolean => isActive(t) && attention(t).glyph !== ">" && !isSnoozed(t, now);

/**
 * The deck on Now: every thread waiting for the operator, less the ones they put away here and T3
 * has not confirmed yet. Questions, approvals, failed, finished unseen, then the rest, each newest
 * first. The phone counts the same deck.
 */
export function deck(state: Pick<State, "away" | "now" | "shell">): ThreadShell[] {
  return [...state.shell.threads.values()]
    .filter((t) => waits(t, state.now) && !state.away.has(t.id))
    .sort((a, b) => rank(a) - rank(b) || stoppedAt(b).localeCompare(stoppedAt(a)));
}

/** T-3PO's tag, or a dev checkout's `<demo tag>: T-3PO`. */
export const isT3po = (t: ThreadShell): boolean => t.tags?.some((tag) => tag === T3PO_NAME || tag.endsWith(`: ${T3PO_NAME}`)) ?? false;

/** The project a thread shows under. None for T-3PO, which lives in T3's "No project". */
const projectTitle = (shell: Shell, t: ThreadShell): string | undefined => (isT3po(t) ? undefined : shell.projects.get(t.projectId)?.title);

/** `project: title` with the project as `shortProject` cuts it, or the title alone when there is none. */
export function threadName(shell: Shell, t: ThreadShell): string {
  const project = shortProject(shell, t);
  return project ? `${project}: ${t.title}` : t.title;
}

const MACHINE_TAG_PX = 110;

/** The thread's machine as a row shows it: its name, cut to fit a short tag. Empty when no machine is named. */
export const machineTag = (t: ThreadShell): string => (t.machine?.label ? fitWidth(asciiLine(t.machine.label), MACHINE_TAG_PX) : "");

/** When the thread's run started: T3's own time, else when the HUD saw it start working. */
export const runStart = (t: ThreadShell, seen: ReadonlyMap<ThreadId, string>): string | null =>
  t.latestRunStartedAt ?? seen.get(t.id) ?? null;

const PROJECT_PX = 110;

/**
 * The project's name as a row shows it: whole when it fits in about ten letters, otherwise its
 * first word (`remnant-decomposition` reads `remnant`), otherwise cut. Null when unknown, and for T-3PO.
 */
export function shortProject(shell: Shell, t: ThreadShell): string | null {
  const title = projectTitle(shell, t);
  if (!title) return null;
  let name = asciiLine(title);
  if (textWidth(name) <= PROJECT_PX) return name;
  name = name.split(/[-_ .]/)[0] || name;
  while (textWidth(name) > PROJECT_PX) name = name.slice(0, -1);
  return name;
}
