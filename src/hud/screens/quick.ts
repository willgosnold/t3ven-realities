// Quick reply: a short list of messages a tap sends. It steers a working thread and starts an idle one.
// T3 Code's suggested next message, when the thread has one, comes first, in quotes.
import type { ThreadId } from "../../t3/types.ts";
import { suggestionFor } from "../../t3/suggestion.ts";
import { notify } from "../notice.ts";
import { backToThread } from "../open.ts";
import { attention, threadName } from "../shell.ts";
import type { Effect, Screen, ScreenModule, State } from "../state.ts";
import { asciiLine, fit } from "../text.ts";

type Quick = Extract<Screen, { kind: "quick" }>;

const REPLIES = ["Continue", "Run the tests", "Commit it", "Explain briefly", "Stop and summarize"];
const ROW_BYTES = 63;

/** T3 Code's predicted next message for the thread, while the run that made it is the latest. */
export function suggested(state: State, threadId: ThreadId): string | null {
  const t = state.shell.threads.get(threadId);
  return t ? suggestionFor(t, state.suggestions.get(threadId)) : null;
}

/** What a screen that shows the suggestion wants while on top. */
export const wantSuggestion = (threadId: ThreadId): Effect => ({ type: "t3.subscribeSuggestion", threadId });

/** The suggestion as one list row: quoted, and cut to fit with `...` after `prefix`. */
export const suggestionLabel = (text: string, prefix = ""): string => `${prefix}"${fit(asciiLine(text), ROW_BYTES - prefix.length - 2)}"`;

export const quick: ScreenModule<Quick> = {
  view(state, s) {
    const t = state.shell.threads.get(s.threadId)!;
    const steer = attention(t).glyph === ">";
    const suggestion = suggested(state, s.threadId);
    const row = (text: string, label = text) => ({ label, target: { kind: "quick" as const, threadId: s.threadId, text } });
    return {
      strip: { text: threadName(state.shell, t), aside: steer ? "steer ->" : "->" },
      body: { kind: "list", items: [...(suggestion ? [row(suggestion, suggestionLabel(suggestion))] : []), ...REPLIES.map((text) => row(text))] },
    };
  },

  update(state, s, msg) {
    if (msg.type !== "tap" || msg.target?.kind !== "quick" || msg.target.threadId !== s.threadId) return;
    const effect = { type: "say" as const, to: { kind: "thread" as const, threadId: s.threadId }, text: msg.target.text };
    return notify({ state: backToThread(state, s.threadId), effects: [effect] }, "Sent");
  },

  alive: (state, s) => state.shell.threads.has(s.threadId),

  talksTo: (_state, s) => ({ kind: "thread", threadId: s.threadId }),

  wants: (_state, s) => [wantSuggestion(s.threadId)],
};
