// Finding, creating and resetting the T-3PO thread. Uses the T3 client; holds no state.
import type { T3Client } from "../t3/client.ts";
import type { ProjectId, ProjectShell, ThreadId, ThreadShell } from "../t3/types.ts";
import { withHudSuffix } from "./hud.ts";
import { T3PO_INSTRUCTIONS } from "./prompt.ts";

/** The exact title T-3PO is recognised by. A dev checkout passes its demo-tagged title instead. */
export const T3PO_TITLE = "T-3PO";

/** The two client calls T-3PO needs, so it does not depend on the rest of the client. */
export type T3poClient = Pick<T3Client, "launchThread" | "dispatch">;

export interface T3poModel {
  instanceId: string;
  model: string;
  options?: { id: string; value: string | boolean }[];
}

export const T3PO_DEFAULT_MODEL: T3poModel = { instanceId: "claudeAgent", model: "claude-sonnet-5-5", options: [{ id: "effort", value: "low" }] };

export interface T3poPlace {
  /** Active and archived threads from the shell stream. */
  threads: readonly ThreadShell[];
  /** The project T-3PO lives in. `t3poHome` picks it. */
  projectId: ProjectId;
  title?: string;
  model?: T3poModel;
}

/** T-3PO's home: T3's built-in "No project" scratch project, so it never sits in a repo. */
export const t3poHome = (projects: readonly ProjectShell[]): ProjectId | null =>
  projects.find((p) => p.title === "No project")?.id ?? null;

/** Every live thread titled exactly like T-3PO, newest first. */
function candidates(threads: readonly ThreadShell[], title: string): ThreadShell[] {
  return threads
    .filter((t) => t.title === title && t.archivedAt === null && t.parentThreadId === null)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export const findT3po = (threads: readonly ThreadShell[], title = T3PO_TITLE): ThreadShell | null =>
  candidates(threads, title)[0] ?? null;

/** What the glasses send to T-3PO when the operator speaks on the home screen. */
export const t3poMessage = (spoken: string): string => withHudSuffix(spoken);

async function launch(client: T3poClient, place: T3poPlace): Promise<ThreadId> {
  const res = (await client.launchThread({
    commandId: crypto.randomUUID(),
    projectId: place.projectId,
    title: place.title ?? T3PO_TITLE,
    modelSelection: place.model ?? T3PO_DEFAULT_MODEL,
    runtimeMode: "full-access",
    interactionMode: "default",
    workspaceStrategy: { type: "root" },
    initialMessage: { text: T3PO_INSTRUCTIONS, attachments: [] },
  })) as { threadId?: unknown };
  if (typeof res.threadId !== "string") throw new Error("T3 launched T-3PO without a thread id");
  await client.dispatch({ type: "thread.pin", commandId: crypto.randomUUID(), threadId: res.threadId });
  return res.threadId;
}

/** The T-3PO thread, created with its standing instructions if none is live. */
export async function ensureT3po(client: T3poClient, place: T3poPlace): Promise<ThreadId> {
  return findT3po(place.threads, place.title)?.id ?? launch(client, place);
}

/** A fresh T-3PO. Every older one is archived, so a half-finished earlier reset converges too. */
export async function resetT3po(client: T3poClient, place: T3poPlace): Promise<ThreadId> {
  const old = candidates(place.threads, place.title ?? T3PO_TITLE);
  const id = await launch(client, place);
  for (const t of old) await client.dispatch({ type: "thread.archive", commandId: crypto.randomUUID(), threadId: t.id });
  return id;
}
