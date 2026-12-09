// A card's menu on Now: undo what T-3PO just launched, send T3 Code's suggested next message or
// what its PR calls for, answer or open it, talk to it, move it to another machine, snooze it, or
// settle it.
import { HOME_MACHINE, type Machine, type ThreadId, type ThreadShell } from "../../t3/types.ts";
import { factRows } from "../facts.ts";
import { openThread, putAway, talk, talkTo } from "../open.ts";
import type { Item } from "../page.ts";
import { launchCandidates } from "../../t3po/undo.ts";
import { notify } from "../notice.ts";
import { attention, deck, isT3po, machineTag, pendingApproval, threadName } from "../shell.ts";
import { pop, push, type Screen, type ScreenModule, type State } from "../state.ts";
import { replyRows, sendRow, suggestionLabel, wantSuggestion } from "./quick.ts";

type Card = Extract<Screen, { kind: "card" }>;

const SEND = "Send ";

/** Whether the thread still has a card on Now. Its menu, and the snooze choices under it, live only that long. */
export const onDeck = (state: State, threadId: ThreadId): boolean => deck(state).some((t) => t.id === threadId);

/** The other machines awake in the deck, where the thread could go. None while the deck has one machine, and none for T-3PO, which lives on the home machine. */
function movesFor(state: State, t: ThreadShell): Machine[] {
  if (state.machines.size < 2 || isT3po(t)) return [];
  const here = t.machine?.id ?? HOME_MACHINE;
  return [...state.machines.values()].map((m) => m.machine).filter((m) => m.id !== here);
}

export const card: ScreenModule<Card> = {
  view(state, s) {
    const t = state.shell.threads.get(s.threadId)!;
    const { threadId } = s;
    const glyph = attention(t).glyph;
    const undo = isT3po(t) && launchCandidates(t, state.shell.threads.values()).length > 0;
    const rows: Item[] = [
      ...(undo ? [{ label: "Undo", target: { kind: "card", threadId, action: "undo" } } as const] : []),
      ...replyRows(state, threadId, factRows(t)).map(({ text, quoted }) => ({ label: quoted ? suggestionLabel(text, SEND) : text, target: { kind: "quick", threadId, text } }) as const),
      { label: glyph === "?" ? "Answer" : "Open", target: { kind: "card", threadId, action: "open" } },
      { label: "Talk", target: { kind: "talk", to: talkTo(state, threadId) } },
      ...movesFor(state, t).map((to) => ({ label: `Move to ${to.label}`, target: { kind: "move", threadId, to } }) as const),
      // T3 Code does not snooze a thread that waits on an approval: it would wake at once.
      ...(pendingApproval(t) ? [] : [{ label: "Snooze", target: { kind: "card", threadId, action: "snooze" } } as const]),
      { label: "Settle", target: { kind: "card", threadId, action: "settle" } },
    ];
    return { strip: { text: threadName(state.shell, t), aside: [glyph.trim(), machineTag(t)].filter(Boolean).join(" ") }, body: { kind: "menu", items: rows } };
  },

  update(state, s, msg) {
    if (msg.type !== "tap") return;
    const target = msg.target;
    if (target?.kind === "talk") return talk(state, target.to);
    if (target?.kind === "move" && target.threadId === s.threadId) {
      return notify({ state: pop(state), effects: [{ type: "t3.move", threadId: s.threadId, to: target.to }] }, "Moving");
    }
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
