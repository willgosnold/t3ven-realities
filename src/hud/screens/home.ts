// Now: what happened while the operator was not looking, attention first, under a strip of counts.
import type { ConnectionStatus, ThreadShell } from "../../t3/types.ts";
import type { Item, Strip } from "../page.ts";
import { activeThreads, attention, attentionCounts, runStart, shortProject, type Shell } from "../shell.ts";
import { openThread } from "../open.ts";
import type { ScreenModule, State } from "../state.ts";
import { asciiLine, textWidth } from "../text.ts";

type Home = { kind: "home" };

const CONNECTION: Record<ConnectionStatus, string> = { live: "live", connecting: "connecting", offline: "offline" };

/** Non-zero counts by glyph, like `?1 +2 >1`, or `All clear` when nothing is news. */
function homeStrip(shell: Shell, connection: ConnectionStatus): Strip {
  const counts = attentionCounts(shell).filter((c) => c.count > 0 && c.class.glyph !== " ");
  const news = counts.some((c) => c.class.news);
  const text = news ? counts.map((c) => `${c.class.glyph}${c.count}`).join(" ") : "All clear";
  return { text, aside: CONNECTION[connection] };
}

/**
 * Elapsed time moves in steps, and only on the five-minute marks of the wall clock: 5m, 10m, then
 * 15m, 30m, 45m, then hours, then days. A list cannot change in place, so every new label costs a
 * rebuild that flickers and resets the selection. However often the clock ticks, every working
 * row changes on the same mark, at most once in five minutes, and less often the longer they run.
 */
const MARK_MS = 5 * 60_000;

function elapsed(start: string | null, now: number): string {
  if (!start || !now) return "";
  const m = Math.floor((Math.floor(now / MARK_MS) * MARK_MS - Date.parse(start)) / 60_000);
  if (!(m >= 5)) return "";
  if (m < 15) return `${m - (m % 5)}m`;
  if (m < 60) return `${m - (m % 15)}m`;
  if (m < 24 * 60) return `${Math.floor(m / 60)}h`;
  return `${Math.floor(m / (24 * 60))}d`;
}

/** What the firmware draws of a row before it clips, measured in the simulator, less some slack. */
const ROW_PX = 545;
const ROW_BYTES = 63;
const MAX_ROWS = 20;

/** The longest prefix within both budgets, ending in "..." when cut. */
function cut(s: string, px: number, bytes: number): string {
  if (textWidth(s) <= px && s.length <= bytes) return s;
  let out = s;
  while (out && (textWidth(out + "...") > px || out.length + 3 > bytes)) out = out.slice(0, -1);
  return out.trimEnd() + "...";
}

/** `> web: refactor billing  15m`. The title gives way first, so the glyph, project and time always show. */
function rowLabel(state: State, t: ThreadShell): string {
  const project = shortProject(state.shell, t);
  const glyph = attention(t).glyph;
  const head = `${glyph} ${project ? `${project}: ` : ""}`;
  const time = glyph === ">" ? elapsed(runStart(t, state.runStarts), state.now) : "";
  const tail = time ? `  ${time}` : "";
  return head + cut(asciiLine(t.title), ROW_PX - textWidth(head + tail), ROW_BYTES - head.length - tail.length) + tail;
}

function rows(state: State): Item[] {
  const threads = activeThreads(state.shell);
  const row = (t: ThreadShell): Item => ({ label: rowLabel(state, t), target: { kind: "thread", threadId: t.id } });
  if (threads.length === 0) return [{ label: "(no active threads)" }];
  if (threads.length <= MAX_ROWS) return threads.map(row);
  // The list holds 20 rows. The least urgent threads give way to a last row that says so. It
  // carries no count, so threads starting and finishing out of sight never rebuild the list.
  return [...threads.slice(0, MAX_ROWS - 1).map(row), { label: "  ... more" }];
}

export const home: ScreenModule<Home> = {
  view(state) {
    return { strip: homeStrip(state.shell, state.connection), body: { kind: "list", items: rows(state) } };
  },

  update(state, _screen, msg) {
    if (msg.type !== "tap" || msg.target?.kind !== "thread") return;
    return openThread(state, msg.target.threadId);
  },

  /** The clock, while a working row can show its time. */
  wants(state) {
    const timed = activeThreads(state.shell).some((t) => attention(t).glyph === ">" && runStart(t, state.runStarts));
    return timed ? [{ type: "clock" }] : [];
  },
};
