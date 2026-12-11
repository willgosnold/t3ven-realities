// Actions: what a tap can do to a thread that is not asking anything. Only the rows that apply.
import type { ThreadShell } from "../../t3/types.ts";
import { notify } from "../notice.ts";
import { backToThread, putAway, talk } from "../open.ts";
import type { Item } from "../page.ts";
import { attention, threadName } from "../shell.ts";
import { push, replace, type Screen, type ScreenModule, type State, type Step, type Target } from "../state.ts";

type Actions = Extract<Screen, { kind: "actions" }>;
type Action = Extract<Target, { kind: "action" }>["action"];

/** One row per action, in menu order. `Talk` comes first and lives outside the table, since voice owns it. */
const ACTIONS: { action: Action; label: string; applies(t: ThreadShell): boolean; run(state: State, s: Actions): Step }[] = [
  {
    action: "interrupt",
    label: "Interrupt",
    applies: (t) => attention(t).glyph === ">",
    run: (state, s) => notify({ state: backToThread(state, s.threadId), effects: [{ type: "t3.interrupt", threadId: s.threadId }] }, "Stopped"),
  },
  {
    action: "quick",
    label: "Quick reply",
    applies: () => true,
    run: (state, s) => ({ state: push(state, { kind: "quick", threadId: s.threadId }), effects: [] }),
  },
  {
    action: "settle",
    label: "Settle",
    applies: () => true,
    run: (state, s) => putAway(state, s.threadId, { type: "t3.settle", threadId: s.threadId }, "Settled"),
  },
];

/** Whether the reader under this menu stands on an older entry, away from the thread's latest. */
const awayFromLatest = (state: State, threadId: string) =>
  state.nav.some((s) => s.kind === "thread" && s.threadId === threadId && s.spot !== undefined && s.spot.kind !== "latest");

export const actions: ScreenModule<Actions> = {
  view(state, s) {
    const t = state.shell.threads.get(s.threadId)!;
    const rows: Item[] = ACTIONS.filter((a) => a.applies(t)).map((a) => ({
      label: a.label,
      target: { kind: "action", threadId: s.threadId, action: a.action },
    }));
    const talkRow: Item = { label: "Talk", target: { kind: "talk", to: { kind: "thread", threadId: s.threadId } } };
    const home: Item[] = awayFromLatest(state, s.threadId) ? [{ label: "Latest", target: { kind: "latest", threadId: s.threadId } }] : [];
    return {
      strip: { text: threadName(state.shell, t), aside: attention(t).glyph.trim() },
      body: { kind: "menu", items: [...home, talkRow, ...rows] },
    };
  },

  update(state, s, msg) {
    if (msg.type !== "tap") return;
    const target = msg.target;
    if (target?.kind === "talk") return talk(state, target.to);
    if (target?.kind === "latest" && target.threadId === s.threadId) return { state: replace(backToThread(state, target.threadId), { kind: "thread", threadId: target.threadId }), effects: [] };
    if (target?.kind !== "action" || target.threadId !== s.threadId) return;
    return ACTIONS.find((a) => a.action === target.action)!.run(state, s);
  },

  alive: (state, s) => state.shell.threads.has(s.threadId),

  talksTo: (_state, s) => ({ kind: "thread", threadId: s.threadId }),
};
