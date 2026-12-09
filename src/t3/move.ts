// Moving a thread to another machine, as T3 Code's own Move does: `threadHandoff.options` asks the
// thread's machine where it could go, and `threadHandoff.start` moves it there with its
// conversation, its unpushed commits and its uncommitted work. Only the thread's own machine can
// move it, and only to a machine that machine links to. T3 refuses a thread that runs a turn.
import type { T3Client } from "./client.ts";
import type { ThreadId } from "./types.ts";

/** Where the move should go: a linked machine's environment id, else its label (the home machine). */
export interface MoveTarget {
  readonly environmentId?: string;
  readonly label: string;
}

export type MoveOutcome =
  /** It continues there as `threadId`; the copy here only reads. */
  | { readonly kind: "moved"; readonly to: string; readonly threadId: ThreadId }
  /** T3 took it and finishes it on its own. */
  | { readonly kind: "moving"; readonly to: string }
  /** Nothing moved, and T3's reason why. */
  | { readonly kind: "refused"; readonly to: string; readonly why: string };

interface Option {
  environmentId: string;
  label: string;
  projectId: string | null;
  reason: string | null;
}

const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

function decodeOptions(v: unknown): Option[] {
  const list = (v as { options?: unknown } | null)?.options;
  if (!Array.isArray(list)) throw new Error("T3 sent no move options");
  return list.flatMap((o: Record<string, unknown>) => {
    const environmentId = str(o?.environmentId);
    return environmentId ? [{ environmentId, label: str(o.label) ?? environmentId, projectId: str(o.projectId), reason: str(o.reason) }] : [];
  });
}

/** T3's own words from a refused request, which the client wraps in the failure's JSON. */
export function reasonOf(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err);
  const said = /"message":"((?:[^"\\]|\\.)*)"/.exec(text)?.[1];
  if (!said) return text;
  try {
    return JSON.parse(`"${said}"`) as string;
  } catch {
    return said;
  }
}

const sameLabel = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Moves the thread to `target`. A refusal is an outcome, not an error: the operator is told why. */
export async function moveThread(client: Pick<T3Client, "request">, threadId: ThreadId, target: MoveTarget): Promise<MoveOutcome> {
  let options: Option[];
  try {
    options = decodeOptions(await client.request("threadHandoff.options", { threadId }));
  } catch (err) {
    return { kind: "refused", to: target.label, why: reasonOf(err) };
  }
  const pick = options.find((o) => o.environmentId === target.environmentId) ?? options.find((o) => sameLabel(o.label, target.label));
  if (!pick) return { kind: "refused", to: target.label, why: `This thread's machine has no link to ${target.label}.` };
  const to = pick.label;
  if (!pick.projectId) return { kind: "refused", to, why: pick.reason ?? `No project on ${to} for this thread.` };
  let handoff: Record<string, unknown> | null;
  try {
    handoff = (await client.request("threadHandoff.start", { threadId, environmentId: pick.environmentId, projectId: pick.projectId })) as Record<string, unknown> | null;
  } catch (err) {
    return { kind: "refused", to, why: reasonOf(err) };
  }
  if (handoff?.state === "departed" && str(handoff.threadId)) return { kind: "moved", to, threadId: handoff.threadId as ThreadId };
  if (handoff?.state === "failed") return { kind: "refused", to, why: str(handoff.lastError) ?? "The move failed." };
  return { kind: "moving", to };
}

/** What the operator reads: one short line. */
export function moveLine(outcome: MoveOutcome): string {
  if (outcome.kind === "moved") return `Moved to ${outcome.to}`;
  if (outcome.kind === "moving") return `Moving to ${outcome.to}`;
  return `Not moved: ${outcome.why}`;
}

const SHORT: [RegExp, (to: string) => string][] = [
  [/running a turn/i, () => "Stop it first"],
  [/subagents/i, () => "Subagents still work"],
  [/project/i, (to) => `No project on ${to}`],
  [/no link|not linked/i, (to) => `${to} not linked`],
  [/not answering|stopped answering|offline/i, (to) => `${to} asleep`],
];

/** The outcome in the few words a strip's aside holds. */
export function moveNotice(outcome: MoveOutcome): string {
  if (outcome.kind !== "refused") return moveLine(outcome);
  const hit = SHORT.find(([re]) => re.test(outcome.why));
  return hit ? hit[1](outcome.to) : "Not moved";
}
