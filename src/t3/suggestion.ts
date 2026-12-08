// T3 Code's prompt suggestion: after a completed Claude or Codex turn, the provider predicts the
// operator's next message. One per thread, behind `orchestration.subscribePromptSuggestion`.
import type { T3Client } from "./client.ts";
import type { Suggestion, ThreadShell } from "./types.ts";

/** A `subscribePromptSuggestion` value. Null when the server has none or sends something else. */
export function decodeSuggestion(v: unknown): Suggestion | null {
  if (typeof v !== "object" || v === null) return null;
  const { runId, text } = v as Record<string, unknown>;
  if (typeof runId !== "string" || typeof text !== "string" || !text.trim()) return null;
  return { runId, text: text.trim() };
}

/**
 * The suggestion's text while the run that made it is the thread's latest and completed, as T3
 * Code offers it. Null once another run starts, or for a run that failed or was stopped.
 */
export const suggestionFor = (t: ThreadShell, s: Suggestion | null | undefined): string | null =>
  s && t.latestRunId === s.runId && t.status === "completed" ? s.text : null;

/**
 * Whether T3 Code's Labs setting Suggest next prompt is on. `server.getSettings` needs only the
 * read scope, so any paired client can tell. Null when the server does not say.
 */
export async function suggestionsOn(client: Pick<T3Client, "request">): Promise<boolean | null> {
  const s = (await client.request("server.getSettings", {}).catch(() => null)) as { promptSuggestionsEnabled?: unknown } | null;
  return typeof s?.promptSuggestionsEnabled === "boolean" ? s.promptSuggestionsEnabled : null;
}
