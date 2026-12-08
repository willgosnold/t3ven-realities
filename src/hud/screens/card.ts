// A card's menu on Now: undo what T-3PO just launched, send T3 Code's suggested next message or
// what its PR calls for, answer or open it, talk to it, snooze it, or settle it.
import type { ThreadId } from "../../t3/types.ts";
import { factRows } from "../facts.ts";
import { openThread, putAway, talk, talkTo } from "../open.ts";
import type { Item } from "../page.ts";
import { launchCandidates } from "../../t3po/undo.ts";
import { notify } from "../notice.ts";
import { attention, deck, isT3po, pendingApproval, threadName } from "../shell.ts";
import { pop, push, type Screen, type ScreenModule, type State } from "../state.ts";
import { sendRow, suggested, suggestionLabel, wantSuggestion } from "./quick.ts";

type Card = Extract<Screen, { kind: "card" }>;

const SEND = "Send ";

/** Whether the thread still has a card on Now. Its menu, and the snooze choices under it, live only that long. */
export const onDeck = (state: State, threadId: ThreadId): boolean => deck(state).some((t) => t.id === threadId);

export const card: ScreenModule<Card> = {
  view(state, s) {
    const t = state.shell.threads.get(s.threadId)!;
    const { threadId } = s;
    const glyph = attention(t).glyph;
    const suggestion = suggested(state, threadId);
    const undo = isT3po(t) && launchCandidates(t, state.shell.threads.values()).length > 0;
    const rows: Item[] = [
      ...(undo ? [{ label: "Undo", target: { kind: "card", threadId, action: "undo" } } as const] : []),
      ...(suggestion ? [{ label: suggestionLabel(suggestion, SEND), target: { kind: "quick", threadId, text: suggestion } } as const] : []),
      ...factRows(t).map((text) => ({ label: text, target: { kind: "quick", threadId, text } }) as const),
      { label: glyph === "?" ? "Answer" : "Open", target: { kind: "card", threadId, action: "open" } },
      { label: "Talk", target: { kind: "talk", to: talkTo(state, threadId) } },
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
      return sendRow(state, s.threadId, target.text, SEND, pop);
    }
    if (target?.kind !== "card" || target.threadId !== s.threadId) return;
    switch (target.action) {
      case "open":
        return openThread(pop(state), s.threadId);
      case "settle":
        return putAway(state, s.threadId, { type: "t3.settle", threadId: s.threadId }, "Settled");
      case "snooze":
        return { state: push(state, { kind: "snooze", threadId: s.threadId }), effects: [] };
      case "undo":
        return notify({ state: pop(state), effects: [{ type: "t3po.undo", threadId: s.threadId }] }, "Undoing");
    }
  },

  alive: (state, s) => onDeck(state, s.threadId),

  talksTo: (state, s) => talkTo(state, s.threadId),

  wants: (_state, s) => [wantSuggestion(s.threadId)],
};
