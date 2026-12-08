// A card's menu on Now: send T3 Code's suggested next message, answer or open it, talk to it,
// snooze it, or settle it.
import { notify } from "../notice.ts";
import { openThread, putAway, talk } from "../open.ts";
import type { Item } from "../page.ts";
import { attention, pendingApproval, threadName } from "../shell.ts";
import { pop, push, type Screen, type ScreenModule } from "../state.ts";
import { suggested, suggestionLabel, wantSuggestion } from "./quick.ts";

type Card = Extract<Screen, { kind: "card" }>;

export const card: ScreenModule<Card> = {
  view(state, s) {
    const t = state.shell.threads.get(s.threadId)!;
    const { threadId } = s;
    const glyph = attention(t).glyph;
    const suggestion = suggested(state, threadId);
    const rows: Item[] = [
      ...(suggestion ? [{ label: suggestionLabel(suggestion, "Send "), target: { kind: "quick", threadId, text: suggestion } } as const] : []),
      { label: glyph === "?" ? "Answer" : "Open", target: { kind: "card", threadId, action: "open" } },
      { label: "Talk", target: { kind: "talk", to: { kind: "thread", threadId } } },
      // T3 Code does not snooze a thread that waits on an approval: it would wake at once.
      ...(pendingApproval(t) ? [] : [{ label: "Snooze", target: { kind: "card", threadId, action: "snooze" } } as const]),
      { label: "Settle", target: { kind: "card", threadId, action: "settle" } },
    ];
    return { strip: { text: threadName(state.shell, t), aside: glyph.trim() }, body: { kind: "list", items: rows } };
  },

  update(state, s, msg) {
    if (msg.type !== "tap") return;
    const target = msg.target;
    if (target?.kind === "talk") return talk(state, target.to);
    if (target?.kind === "quick" && target.threadId === s.threadId) {
      return notify({ state: pop(state), effects: [{ type: "say", to: { kind: "thread", threadId: s.threadId }, text: target.text }] }, "Sent");
    }
    if (target?.kind !== "card" || target.threadId !== s.threadId) return;
    switch (target.action) {
      case "open":
        return openThread(pop(state), s.threadId);
      case "settle":
        return putAway(state, s.threadId, { type: "t3.settle", threadId: s.threadId }, "Settled");
      case "snooze":
        return { state: push(state, { kind: "snooze", threadId: s.threadId }), effects: [] };
    }
  },

  alive: (state, s) => state.shell.threads.has(s.threadId),

  talksTo: (_state, s) => ({ kind: "thread", threadId: s.threadId }),

  wants: (_state, s) => [wantSuggestion(s.threadId)],
};
