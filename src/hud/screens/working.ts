// Working: the agents at work, newest run first, for when the operator wants to watch or steer
// one. A tap opens its live Thread screen.
import type { ThreadShell } from "../../t3/types.ts";
import { openThread } from "../open.ts";
import { fitRow, type Item } from "../page.ts";
import { machineTag, runStart, shortProject, workingThreads } from "../shell.ts";
import type { Screen, ScreenModule, State } from "../state.ts";
import { asciiLine } from "../text.ts";

type Working = Extract<Screen, { kind: "working" }>;

/**
 * Elapsed time moves in steps, and only on the five-minute marks of the wall clock: 5m, 10m, then
 * 15m, 30m, 45m, then hours, then days. A list cannot change in place, so every new label costs a
 * rebuild that flickers and resets the selection. However often the clock ticks, every row
 * changes on the same mark, at most once in five minutes, and less often the longer they run.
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

const MAX_ROWS = 20;

/** `web: refactor billing  15m  [bob]`. The title gives way first, so the project, time and machine always show. */
function rowLabel(state: State, t: ThreadShell): string {
  const project = shortProject(state.shell, t);
  const head = project ? `${project}: ` : "";
  const tag = machineTag(t);
  const tail = [elapsed(runStart(t, state.runStarts), state.now), tag && `[${tag}]`].filter(Boolean).map((p) => `  ${p}`).join("");
  return head + fitRow(asciiLine(t.title), head + tail) + tail;
}

function rows(state: State): Item[] {
  const threads = workingThreads(state.shell);
  const row = (t: ThreadShell): Item => ({ label: rowLabel(state, t), target: { kind: "thread", threadId: t.id } });
  if (threads.length === 0) return [{ label: "No agents working" }];
  if (threads.length <= MAX_ROWS) return threads.map(row);
  // The list holds 20 rows. The oldest runs give way to a last row that says so. It carries no
  // count, so threads starting and finishing out of sight never rebuild the list.
  return [...threads.slice(0, MAX_ROWS - 1).map(row), { label: "... more" }];
}

export const working: ScreenModule<Working> = {
  view: (state) => ({ strip: { text: "Working", aside: `> ${workingThreads(state.shell).length}` }, body: { kind: "menu", items: rows(state) } }),

  update(state, _s, msg) {
    if (msg.type !== "tap" || msg.target?.kind !== "thread") return;
    return openThread(state, msg.target.threadId);
  },

  /** The clock, while a row can show its time. */
  wants: (state) => (workingThreads(state.shell).some((t) => runStart(t, state.runStarts)) ? [{ type: "clock" }] : []),
};
