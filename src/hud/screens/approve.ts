// Approve: a plain list for the rare approval. Approvals get no design work (docs/SPECS.md).
import type { ApprovalDecision, RuntimeRequestId, ThreadId } from "../../t3/types.ts";
import { pendingApproval, threadName } from "../shell.ts";
import { pop, type ScreenModule, type State } from "../state.ts";

type Approve = { kind: "approve"; threadId: ThreadId; requestId: RuntimeRequestId };

const CHOICES: readonly [string, ApprovalDecision][] = [
  ["Allow", "accept"],
  ["Allow for session", "acceptForSession"],
  ["Deny", "decline"],
];

/** The thread and request kind while the request on screen is still the one pending. */
function pending(state: State, s: Approve) {
  const t = state.shell.threads.get(s.threadId);
  const approval = t ? pendingApproval(t) : null;
  return t && approval?.id === s.requestId ? { thread: t, kind: approval.kind } : null;
}

export const approve: ScreenModule<Approve> = {
  view(state, s) {
    const { thread, kind } = pending(state, s)!;
    return {
      strip: { text: threadName(state.shell, thread), aside: `! ${kind}` },
      body: {
        kind: "list",
        items: CHOICES.map(([label, decision]) => ({
          label,
          target: { kind: "decide" as const, threadId: s.threadId, requestId: s.requestId, decision },
        })),
      },
    };
  },

  update(state, s, msg) {
    if (msg.type !== "tap" || msg.target?.kind !== "decide") return;
    const { threadId, requestId, decision } = msg.target;
    if (threadId !== s.threadId || requestId !== s.requestId) return;
    return { state: pop(state), effects: [{ type: "t3.respond", threadId, requestId, decision }] };
  },

  alive: (state, s) => pending(state, s) !== null,

  talksTo: (_state, s) => ({ kind: "thread", threadId: s.threadId }),
};
