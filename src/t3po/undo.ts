// Undo: stop and archive the threads T-3PO's latest run launched, while they still work, on
// whichever machine each one is. Undo takes back a launch, never finished work: a thread that has
// stopped is a card of its own. The shell only narrows the search; each thread is proven T-3PO's
// by its own first message, never by T-3PO's reply text.
import type { T3Client } from "../t3/client.ts";
import { archiveThread, interrupt } from "../t3/commands.ts";
import type { ThreadId, ThreadShell, ThreadStatus } from "../t3/types.ts";

const WORKING: ReadonlySet<ThreadStatus> = new Set(["preparing", "queued", "starting", "running", "waiting"]);

/**
 * Live top-level threads, on any machine, created while T-3PO's latest run ran that are still
 * working. Only candidates: a thread the operator started by hand in that window is one too, and
 * `undoLaunches` drops it. Another machine's clock is trusted to agree with T-3PO's.
 */
export function launchCandidates(t3po: ThreadShell, threads: Iterable<ThreadShell>): ThreadShell[] {
  const start = t3po.latestRunStartedAt;
  if (!start) return [];
  const end = t3po.latestRunCompletedAt ?? null;
  return [...threads].filter(
    (t) =>
      t.id !== t3po.id &&
      t.archivedAt === null &&
      t.parentThreadId === null &&
      WORKING.has(t.status) &&
      !!t.createdAt &&
      t.createdAt >= start &&
      (end === null || t.createdAt <= end),
  );
}

/**
 * The thread whose agent launched this one, from a `/transcript` body. T3 stamps the first message
 * of a thread an agent launches with `t3_thread_launch`: `senderThreadId` when the agent is on the
 * same machine, `linkedSender.threadId` when it launched over a link from another.
 */
export function launcherOf(transcript: unknown): ThreadId | null {
  const items = (transcript as { items?: unknown } | null)?.items;
  if (!Array.isArray(items)) return null;
  for (const entry of items) {
    const item = (entry as { item?: { type?: unknown; senderThreadId?: unknown; linkedSender?: { threadId?: unknown } } } | null)?.item;
    if (item?.type !== "user_message") continue;
    if (typeof item.senderThreadId === "string") return item.senderThreadId;
    return typeof item.linkedSender?.threadId === "string" ? item.linkedSender.threadId : null;
  }
  return null;
}

export type UndoClient = Pick<T3Client, "get" | "run">;

const transcriptPath = (id: ThreadId) => `/api/orchestration/threads/${encodeURIComponent(id)}/transcript`;

/**
 * Stops and archives every thread T-3PO's latest run launched that still works, each on its own
 * machine's client. Returns the ones it undid.
 */
export async function undoLaunches(clientFor: (t: ThreadShell) => UndoClient, t3po: ThreadShell, threads: Iterable<ThreadShell>): Promise<ThreadShell[]> {
  const undone: ThreadShell[] = [];
  for (const t of launchCandidates(t3po, threads)) {
    const client = clientFor(t);
    const body = await client.get(transcriptPath(t.id), { "x-t3-orchestration-protocol": "2" });
    if (launcherOf(body) !== t3po.id) continue;
    await client.run(interrupt(t.id));
    await client.run(archiveThread(t.id));
    undone.push(t);
  }
  return undone;
}

/** A thread's title, and its machine while the deck mixes machines: what Undo says it took back. */
export const whereTitle = (t: ThreadShell): string => (t.machine ? `${t.title} on ${t.machine.label}` : t.title);
