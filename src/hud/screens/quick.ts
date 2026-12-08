// Quick reply: a short list of messages a tap sends. It steers a working thread and starts an idle one.
// The replies the agent offered under its HUD block come first, then T3 Code's suggested next
// message, both in quotes. Then the operator's own phrases for the thread's situation, then
// defaults (see ../phrases.ts). `replyRows` is that order, for the card's menu too.
import type { ThreadId } from "../../t3/types.ts";
import { suggestionFor } from "../../t3/suggestion.ts";
import { notify } from "../notice.ts";
import { backToThread, confirm } from "../open.ts";
import { phraseKey, QUICK_ROWS, replies, SITUATION } from "../phrases.ts";
import { agentOptions, attention, stoppedAt, threadName } from "../shell.ts";
import { fitRow } from "../page.ts";
import type { Effect, Screen, ScreenModule, State, Step } from "../state.ts";
import { asciiLine } from "../text.ts";

type Quick = Extract<Screen, { kind: "quick" }>;

/** T3 Code's predicted next message for the thread, while the run that made it is the latest. */
export function suggested(state: State, threadId: ThreadId): string | null {
  const t = state.shell.threads.get(threadId);
  return t ? suggestionFor(t, state.suggestions.get(threadId)) : null;
}

/** A row that sends words. `quoted`: the agent or T3 Code wrote them for the operator. */
export interface Reply {
  text: string;
  quoted: boolean;
}

/**
 * Whether T3 Code's suggestion says what an option already says: the same words, or, for longer
 * ones, three quarters of the shorter's words in the other. Options themselves only drop exact
 * repeats, since the agent offers "Use the first name" and "Use the first name, no suffix" on purpose.
 */
function paraphrase(a: string, b: string): boolean {
  const [x, y] = [new Set(phraseKey(a).split(" ")), new Set(phraseKey(b).split(" "))];
  const shared = [...x].filter((w) => y.has(w)).length;
  return phraseKey(a) === phraseKey(b) || (Math.min(x.size, y.size) >= 3 && shared >= 0.75 * Math.min(x.size, y.size));
}

/**
 * The words a thread's menus offer to send, in order: the agent's options, T3 Code's suggestion
 * unless it paraphrases one of them, then `rest`. A row whose words repeat an earlier row's is
 * left out, and there are at most QUICK_ROWS.
 */
export function replyRows(state: State, threadId: ThreadId, rest: readonly string[]): Reply[] {
  const t = state.shell.threads.get(threadId);
  const options = t ? agentOptions(t, state.feeds.get(threadId)?.reply) : [];
  const suggestion = suggested(state, threadId);
  const fresh = suggestion && !options.some((o) => paraphrase(o, suggestion)) ? [suggestion] : [];
  const seen = new Set<string>();
  const rows: Reply[] = [];
  for (const [text, quoted] of [...[...options, ...fresh].map((t) => [t, true] as const), ...rest.map((t) => [t, false] as const)]) {
    if (rows.length >= QUICK_ROWS || seen.has(phraseKey(text))) continue;
    seen.add(phraseKey(text));
    rows.push({ text, quoted });
  }
  return rows;
}

/** What a screen that shows the suggestion wants while on top. */
export const wantSuggestion = (threadId: ThreadId): Effect => ({ type: "t3.subscribeSuggestion", threadId });

/**
 * One read of a stopped thread's reply per stop, for its outcome and the replies the agent offered.
 * Now's card asks for it, and so do the menus that offer those replies, since a cold start can land
 * on a menu whose card Now never read.
 */
export function wantReply(state: State, threadId: ThreadId): Effect[] {
  const t = state.shell.threads.get(threadId);
  if (!t || attention(t).glyph === ">" || state.connection !== "live" || state.reads.get(t.id) === stoppedAt(t)) return [];
  return [{ type: "t3.read", threadId: t.id, stop: stoppedAt(t) }];
}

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
    const rows = replyRows(state, s.threadId, replies(state.phrases, SITUATION[t.status]));
    return {
      strip: { text: threadName(state.shell, t), aside: steer ? "steer ->" : "->" },
      body: {
        kind: "menu",
        items: rows.map(({ text, quoted }) => ({ label: quoted ? suggestionLabel(text) : text, target: { kind: "quick" as const, threadId: s.threadId, text } })),
      },
    };
  },

  update(state, s, msg) {
    if (msg.type !== "tap" || msg.target?.kind !== "quick" || msg.target.threadId !== s.threadId) return;
    return sendRow(state, s.threadId, msg.target.text, "", (state) => backToThread(state, s.threadId));
  },

  alive: (state, s) => state.shell.threads.has(s.threadId),

  talksTo: (_state, s) => ({ kind: "thread", threadId: s.threadId }),

  wants: (state, s) => [wantSuggestion(s.threadId), ...wantReply(state, s.threadId)],
};
