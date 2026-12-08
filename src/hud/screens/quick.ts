// Quick reply: a short list of messages a tap sends. It steers a working thread and starts an idle one.
import { notify } from "../notice.ts";
import { backToThread } from "../open.ts";
import { attention, threadName } from "../shell.ts";
import type { Screen, ScreenModule } from "../state.ts";

type Quick = Extract<Screen, { kind: "quick" }>;

const REPLIES = ["Continue", "Run the tests", "Commit it", "Explain briefly", "Stop and summarize"];

export const quick: ScreenModule<Quick> = {
  view(state, s) {
    const t = state.shell.threads.get(s.threadId)!;
    const steer = attention(t).glyph === ">";
    return {
      strip: { text: threadName(state.shell, t), aside: steer ? "steer ->" : "->" },
      body: { kind: "list", items: REPLIES.map((text) => ({ label: text, target: { kind: "quick", threadId: s.threadId, text } })) },
    };
  },

  update(state, s, msg) {
    if (msg.type !== "tap" || msg.target?.kind !== "quick" || msg.target.threadId !== s.threadId) return;
    const effect = { type: "say" as const, to: { kind: "thread" as const, threadId: s.threadId }, text: msg.target.text };
    return notify({ state: backToThread(state, s.threadId), effects: [effect] }, "Sent");
  },

  alive: (state, s) => state.shell.threads.has(s.threadId),
};
