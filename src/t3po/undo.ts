// Undo: stop and archive the threads T-3PO's latest run launched, while they still work, on
// whichever machine each one is. Undo takes back a launch, never finished work: a thread that has
// stopped is a card of its own. The shell only narrows the search. Each thread is proven T-3PO's by
// T3's own records, never by T-3PO's reply text: its first message's sender on T-3PO's machine, or
// T-3PO's t3_thread_launch call that returned it, wherever it launched.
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

const itemsOf = (transcript: unknown): { type?: unknown; runId?: unknown; toolName?: unknown; senderThreadId?: unknown; output?: unknown }[] => {
  const items = (transcript as { items?: unknown } | null)?.items;
  return Array.isArray(items) ? items.flatMap((e) => ((e as { item?: object } | null)?.item ? [(e as { item: object }).item] : [])) : [];
};

/**
 * The thread whose agent launched this one, from a `/transcript` body: T3 stamps `senderThreadId`
 * on the first message of a thread an agent on the same machine launches with `t3_thread_launch`.
 * A launch over a link carries no sender there.
 */
export function launcherOf(transcript: unknown): ThreadId | null {
  const first = itemsOf(transcript).find((i) => i.type === "user_message");
  return typeof first?.senderThreadId === "string" ? first.senderThreadId : null;
}

/**
 * The threads T-3PO's run `runId` launched, from T-3PO's own `/transcript`: each `t3_thread_launch`
 * tool call and the thread id its result carries, on whichever machine it named.
 */
export function launchedBy(transcript: unknown, runId: string | null): Set<ThreadId> {
  const ids = new Set<ThreadId>();
  for (const item of itemsOf(transcript)) {
    if (item.type !== "dynamic_tool" || typeof item.toolName !== "string" || !item.toolName.endsWith("t3_thread_launch")) continue;
    if (runId && item.runId !== runId) continue;
    // The result may be the object, or its JSON as text inside the tool's content.
    for (const m of JSON.stringify(item.output ?? null).matchAll(/threadId\\*"\s*:\s*\\*"([^"\\]+)/g)) ids.add(m[1]!);
  }
  return ids;
}

export type UndoClient = Pick<T3Client, "get" | "run">;

const transcriptPath = (id: ThreadId) => `/api/orchestration/threads/${encodeURIComponent(id)}/transcript`;

const PROTOCOL = { "x-t3-orchestration-protocol": "2" };

/**
 * Stops and archives every thread T-3PO's latest run launched that still works, each on its own
 * machine's client. Returns the ones it undid.
 */
export async function undoLaunches(clientFor: (t: ThreadShell) => UndoClient, t3po: ThreadShell, threads: Iterable<ThreadShell>): Promise<ThreadShell[]> {
  const candidates = launchCandidates(t3po, threads);
  if (!candidates.length) return [];
  const launched = launchedBy(await clientFor(t3po).get(transcriptPath(t3po.id), PROTOCOL), t3po.latestRunId ?? null);
  const undone: ThreadShell[] = [];
  for (const t of candidates) {
    const client = clientFor(t);
    if (!launched.has(t.id) && launcherOf(await client.get(transcriptPath(t.id), PROTOCOL)) !== t3po.id) continue;
    await client.run(interrupt(t.id));
    await client.run(archiveThread(t.id));
    undone.push(t);
  }
  return undone;
}

/** A thread's title, and its machine while the deck mixes machines: what Undo says it took back. */
export const whereTitle = (t: ThreadShell): string => (t.machine ? `${t.title} on ${t.machine.label}` : t.title);
