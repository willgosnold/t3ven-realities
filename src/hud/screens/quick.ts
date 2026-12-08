// Quick reply: a short list of messages a tap sends. It steers a working thread and starts an idle one.
// T3 Code's suggested next message, when the thread has one, comes first, in quotes. Then the
// operator's own phrases for the thread's situation, then defaults (see ../phrases.ts).
import type { ThreadId } from "../../t3/types.ts";
import { suggestionFor } from "../../t3/suggestion.ts";
import { notify } from "../notice.ts";
import { backToThread, confirm } from "../open.ts";
import { replies, SITUATION } from "../phrases.ts";
import { fitRow } from "../page.ts";
import { attention, threadName } from "../shell.ts";
import type { Effect, Screen, ScreenModule, State, Step } from "../state.ts";
import { asciiLine } from "../text.ts";

type Quick = Extract<Screen, { kind: "quick" }>;

/** T3 Code's predicted next message for the thread, while the run that made it is the latest. */
export function suggested(state: State, threadId: ThreadId): string | null {
  const t = state.shell.threads.get(threadId);
  return t ? suggestionFor(t, state.suggestions.get(threadId)) : null;
}

/** What a screen that shows the suggestion wants while on top. */
export const wantSuggestion = (threadId: ThreadId): Effect => ({ type: "t3.subscribeSuggestion", threadId });

/** The suggestion as one menu row: quoted, and cut to fit with `...` after `prefix`. */
export const suggestionLabel = (text: string, prefix = ""): string => `${prefix}"${fitRow(asciiLine(text), `${prefix}""`)}"`;

/** Whether `suggestionLabel` had to cut the text, so the row does not show all that a tap would send. */
const cut = (text: string, prefix = ""): boolean => fitRow(asciiLine(text), `${prefix}""`) !== asciiLine(text);

/**
 * A tap on a row that sends `text` to the thread: at once, landing on `back(state)`, or, when the
 * row could not show all of it, on the confirm page first, so nothing goes out unread.
 */
export function sendRow(state: State, threadId: ThreadId, text: string, prefix: string, back: (state: State) => State): Step {
  const to = { kind: "thread" as const, threadId };
  return cut(text, prefix) ? confirm(state, to, text) : notify({ state: back(state), effects: [{ type: "say", to, text }] }, "Sent");
}

export const quick: ScreenModule<Quick> = {
  view(state, s) {
    const t = state.shell.threads.get(s.threadId)!;
    const steer = attention(t).glyph === ">";
    const suggestion = suggested(state, s.threadId);
    const row = (text: string, label = text) => ({ label, target: { kind: "quick" as const, threadId: s.threadId, text } });
    return {
      strip: { text: threadName(state.shell, t), aside: steer ? "steer ->" : "->" },
      body: {
        kind: "menu",
        items: [...(suggestion ? [row(suggestion, suggestionLabel(suggestion))] : []), ...replies(state.phrases, SITUATION[t.status], suggestion).map((text) => row(text))],
      },
    };
  },

  update(state, s, msg) {
    if (msg.type !== "tap" || msg.target?.kind !== "quick" || msg.target.threadId !== s.threadId) return;
    return sendRow(state, s.threadId, msg.target.text, "", (state) => backToThread(state, s.threadId));
  },

  alive: (state, s) => state.shell.threads.has(s.threadId),

  talksTo: (_state, s) => ({ kind: "thread", threadId: s.threadId }),

  wants: (_state, s) => [wantSuggestion(s.threadId)],
};
