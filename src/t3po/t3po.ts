// Finding, creating and resetting the T-3PO thread. Uses the T3 client; holds no state.
import type { T3Client } from "../t3/client.ts";
import { setModel } from "../t3/commands.ts";
import { sameSelection } from "../t3/models.ts";
import type { ModelSelection, ProjectId, ThreadId, ThreadShell } from "../t3/types.ts";
import { T3PO_INSTRUCTIONS } from "./prompt.ts";

/** T-3PO's title and its thread tag. A dev checkout passes its demo-tagged name instead. */
export const T3PO_NAME = "T-3PO";

/** The client calls T-3PO needs, so it does not depend on the rest of the client. */
export type T3poClient = Pick<T3Client, "dispatch" | "ensureScratch" | "launchThread">;

export type T3poModel = ModelSelection;

/** What a new T-3PO runs on. Chosen by `scripts/t3po-check.ts`; the numbers are in docs/T3PO.md. */
export const T3PO_DEFAULT_MODEL: T3poModel = { instanceId: "claudeAgent", model: "claude-opus-5-5", options: [{ id: "effort", value: "medium" }] };

export interface T3poPlace {
  /** Live threads from the shell stream. */
  threads: Iterable<ThreadShell>;
  /** Where to launch it. Absent: T3's "No project" scratch project. */
  projectId?: ProjectId;
  name?: string;
  model?: T3poModel;
}

/** Every live top-level thread tagged with T-3PO's name, newest first. The tag survives a rename. */
function candidates(threads: Iterable<ThreadShell>, name: string): ThreadShell[] {
  return [...threads]
    .filter((t) => t.tags?.includes(name) && t.archivedAt === null && t.parentThreadId === null)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export const findT3po = (threads: Iterable<ThreadShell>, name = T3PO_NAME): ThreadShell | null =>
  candidates(threads, name)[0] ?? null;

/**
 * A new T-3PO, by default in T3's "No project" scratch project, which gives it a private folder
 * outside any repo and which the server creates if it has none. Tagged, then pinned.
 */
async function launch(client: T3poClient, place: T3poPlace): Promise<ThreadId> {
  const name = place.name ?? T3PO_NAME;
  const projectId = place.projectId ?? (await client.ensureScratch());
  const res = (await client.launchThread({
    commandId: crypto.randomUUID(),
    creationSource: "mobile",
    projectId,
    title: name,
    modelSelection: place.model ?? T3PO_DEFAULT_MODEL,
    runtimeMode: "full-access",
    interactionMode: "default",
    workspaceStrategy: { type: "root" },
    initialMessage: { text: T3PO_INSTRUCTIONS, attachments: [] },
  })) as { threadId?: unknown };
  if (typeof res.threadId !== "string") throw new Error("T3 launched T-3PO without a thread id");
  const threadId = res.threadId;
  await client.dispatch({ type: "thread.tag.set", commandId: crypto.randomUUID(), threadId, tag: name, tagged: true });
  await client.dispatch({ type: "thread.pin", commandId: crypto.randomUUID(), threadId });
  return threadId;
}

/** The T-3PO thread, created with its standing instructions if none is live. */
export async function ensureT3po(client: T3poClient, place: T3poPlace): Promise<{ threadId: ThreadId; created: boolean }> {
  const found = findT3po(place.threads, place.name);
  return found ? { threadId: found.id, created: false } : { threadId: await launch(client, place), created: true };
}

/**
 * A fresh T-3PO on the model the old one had. Every older one is archived, so a half-finished
 * earlier reset converges too.
 */
export async function resetT3po(client: T3poClient, place: T3poPlace): Promise<ThreadId> {
  const old = candidates(place.threads, place.name ?? T3PO_NAME);
  const id = await launch(client, { ...place, model: place.model ?? old[0]?.model ?? undefined });
  for (const t of old) await client.dispatch({ type: "thread.archive", commandId: crypto.randomUUID(), threadId: t.id });
  return id;
}

/**
 * Puts T-3PO on `model` from its next turn, keeping its context. The thread holds the choice, so
 * every client that finds T-3PO finds it on this model. With no T-3PO yet, starts one on it.
 * Returns the thread it set.
 */
export async function setT3poModel(client: T3poClient, place: T3poPlace, model: T3poModel): Promise<ThreadId> {
  const found = findT3po(place.threads, place.name);
  if (!found) return launch(client, { ...place, model });
  if (found.model && sameSelection(found.model, model)) return found.id;
  const { payload } = setModel(found.id, found.model?.instanceId ?? model.instanceId, model);
  await client.dispatch(payload);
  return found.id;
}
