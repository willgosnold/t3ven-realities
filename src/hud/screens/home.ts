// Now: what needs the operator, attention first, under a strip of counts.
import type { ConnectionStatus } from "../../t3/types.ts";
import type { Strip } from "../page.ts";
import { activeThreads, attention, attentionCounts, type Shell } from "../shell.ts";
import { push, type ScreenModule } from "../state.ts";
import { asciiLine } from "../text.ts";

type Home = { kind: "home" };

const CONNECTION: Record<ConnectionStatus, string> = { live: "live", connecting: "connecting", offline: "offline" };

/** Non-zero counts by glyph, like `?1 !1 >2`, or `All clear` when nothing needs the operator. */
function homeStrip(shell: Shell, connection: ConnectionStatus): Strip {
  const counts = attentionCounts(shell).filter((c) => c.count > 0 && c.class.glyph !== " ");
  const needs = counts.some((c) => c.class.needsOperator);
  const text = needs ? counts.map((c) => `${c.class.glyph}${c.count}`).join(" ") : "All clear";
  return { text, aside: CONNECTION[connection] };
}

export const home: ScreenModule<Home> = {
  view(state) {
    const rows = activeThreads(state.shell).map((t) => ({
      label: `${attention(t).glyph} ${asciiLine(t.title)}`,
      target: { kind: "thread" as const, threadId: t.id },
    }));
    return {
      strip: homeStrip(state.shell, state.connection),
      body: { kind: "list", items: rows.length ? rows : [{ label: "(no active threads)" }] },
    };
  },

  update(state, _screen, msg) {
    if (msg.type !== "tap" || msg.target?.kind !== "thread") return;
    if (!state.shell.threads.has(msg.target.threadId)) return;
    return { state: push(state, { kind: "thread", threadId: msg.target.threadId }), effects: [] };
  },
};
