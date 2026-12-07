// Thread: the latest reply, with what the thread needs from the operator on top.
import type { ThreadId, ThreadShell } from "../../t3/types.ts";
import { MAX_TEXT_BYTES } from "../page.ts";
import { pendingApproval, threadName } from "../shell.ts";
import { push, type ReplyEntry, type ScreenModule } from "../state.ts";
import { fit, stripMarkdown } from "../text.ts";

type Thread = { kind: "thread"; threadId: ThreadId };

function body(t: ThreadShell, entry: ReplyEntry | undefined): string {
  const approval = pendingApproval(t);
  const head = approval
    ? `! approval needed: ${approval.kind}`
    : t.pendingRuntimeRequest?.kind === "user_input"
      ? "? asking you a question"
      : "";
  const footer = approval ? "[tap: approve] [2x: back]" : "[2x: back]";
  const msg = entry?.reply;
  const text = msg
    ? (msg.role === "assistant" ? "" : "[you] ") + stripMarkdown(msg.text)
    : t.lastError
      ? `error: ${t.lastError}`
      : entry
        ? "(no messages yet)"
        : "(loading...)";
  const budget = MAX_TEXT_BYTES - head.length - footer.length - 4;
  return [head, fit(text, budget), footer].filter(Boolean).join("\n\n");
}

export const thread: ScreenModule<Thread> = {
  view(state, s) {
    const t = state.shell.threads.get(s.threadId)!;
    return {
      strip: { text: threadName(state.shell, t), aside: t.status },
      body: { kind: "text", text: body(t, state.replies.get(t.id)) },
    };
  },

  update(state, s, msg) {
    if (msg.type !== "tap") return;
    const approval = pendingApproval(state.shell.threads.get(s.threadId)!);
    if (!approval) return;
    return { state: push(state, { kind: "approve", threadId: s.threadId, requestId: approval.id }), effects: [] };
  },

  alive: (state, s) => state.shell.threads.has(s.threadId),

  wants(state, s) {
    const t = state.shell.threads.get(s.threadId)!;
    const fresh = state.replies.get(t.id)?.at === t.updatedAt;
    return fresh || state.connection !== "live" ? [] : [{ type: "t3.fetchReply", threadId: t.id, at: t.updatedAt }];
  },
};
