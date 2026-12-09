// Thread: while the agent works, a ticker of what it is doing. When it stops, its reply, outcome
// first, a page at a time. The body is one text container whose text changes, so every update
// is an upgrade in place.
import type { ActivityState, ThreadFeed, ThreadId, ThreadShell } from "../../t3/types.ts";
import { digestLines } from "../../digest/digest.ts";
import { factsLine } from "../facts.ts";
import { grid, type Grid } from "../page.ts";
import { attention, isWorking, machineTag, runStart, threadName, type Shell } from "../shell.ts";
import { seeing, tapThread } from "../open.ts";
import { replace, wantDigest, type Effect, type Screen, type ScreenModule, type State } from "../state.ts";
import { foldLine, fitWidth, fold, outcomeFirst, paginate, stripMarkdown, wrap } from "../text.ts";

type Thread = Extract<Screen, { kind: "thread" }>;


/** The first line while something waits on the operator, in plain words. */
const ASKS: Partial<Record<string, string>> = {
  command: "Waiting for your OK to run a command",
  "file-change": "Waiting for your OK to change a file",
  "file-read": "Waiting for your OK to read a file",
  "mcp-elicitation": "Waiting for your answer to a tool",
  permission: "Waiting for your OK on a permission",
  user_input: "Asking you a question",
};

const MARKS: Record<ActivityState, string> = { done: "", failed: "x ", running: "> " };

function ask(t: ThreadShell): string[] {
  const kind = t.pendingRuntimeRequest?.kind;
  return kind ? [ASKS[kind] ?? "Waiting on you in T3 Code"] : [];
}

/** The last activity lines, newest last, one screen line each, under what waits on the operator. */
function ticker(t: ThreadShell, feed: ThreadFeed | undefined, g: Grid): string {
  const line = (s: string) => fitWidth(foldLine(s, g.glyphs), g.body.width);
  const lines = (feed?.activity ?? []).map((a) => line(MARKS[a.state] + a.label));
  const reply = feed?.reply;
  if (reply?.streaming) lines.push(line(`> ${wrap(fold(stripMarkdown(reply.text), g.glyphs), g.body.width).at(-1) ?? ""}`));
  const lead = ask(t).map(line);
  const shown = [...lead, ...lines.slice(-(g.body.lines - lead.length))];
  return shown.join("\n") || "Starting...";
}

/**
 * The reply, the error or the pending request leading. With no reply, what it did. `digest`: the
 * digest's lines, which lead the reply once they come. Now's cards show it `brief`: those lines
 * alone when there are any, else the reply, which the card cuts to its first lines. Folded as
 * `glyphs` says.
 */
export function replyText(t: ThreadShell, feed: ThreadFeed | undefined, brief: boolean, glyphs: boolean, digest: readonly string[] | null = null): string {
  const error = t.lastError ?? [...(feed?.activity ?? [])].reverse().find((a) => a.state === "failed")?.label;
  const failed = t.status === "failed" ? [error ? `Failed: ${error}` : "Failed"] : [];
  const did = feed?.activity.map((a) => MARKS[a.state] + a.label).join("\n");
  const reply = !feed ? "Loading..." : feed.reply ? outcomeFirst(feed.reply.text, brief, digest) : did || "No reply yet";
  return fold([...ask(t), ...failed, reply].join("\n\n"), glyphs);
}

/** The reply in pages, the facts line first. */
function replyPages(t: ThreadShell, feed: ThreadFeed | undefined, digest: readonly string[] | null, g: Grid): { replyId: string; pages: string[] } {
  const text = [factsLine(t, g.body.width), replyText(t, feed, false, g.glyphs, digest)].filter(Boolean).join("\n\n");
  return { replyId: feed?.reply?.messageId ?? "", pages: paginate(text, g.body.width, g.body.lines, g.maxText) };
}

function paging(state: State, s: Thread) {
  const t = state.shell.threads.get(s.threadId)!;
  const { replyId, pages } = replyPages(t, state.feeds.get(s.threadId), digestLines(t, state.digests.get(t.id)), grid(state.profile));
  const index = s.page?.replyId === replyId ? Math.min(s.page.index, pages.length - 1) : 0;
  return { replyId, pages, index };
}

/** `4m`, `1h5m`, or nothing when the HUD did not see the run start. */
function elapsed(state: State, t: ThreadShell): string {
  const start = runStart(t, state.runStarts);
  if (!start || !state.now) return "";
  const m = Math.max(0, Math.floor((state.now - Date.parse(start)) / 60_000));
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h${m % 60}m`;
}

const aside = (...parts: string[]) => parts.map((p) => p.trim()).filter(Boolean).join(" ");

export const thread: ScreenModule<Thread> = {
  view(state, s) {
    const t = state.shell.threads.get(s.threadId)!;
    const name = threadName(state.shell, t);
    if (isWorking(t)) {
      return {
        strip: { text: name, aside: aside(attention(t).glyph, elapsed(state, t), machineTag(t)) },
        body: { kind: "text", text: ticker(t, state.feeds.get(t.id), grid(state.profile)) },
      };
    }
    const { pages, index } = paging(state, s);
    return {
      strip: { text: name, aside: aside(attention(t).glyph, pages.length > 1 ? `${index + 1}/${pages.length}` : "", machineTag(t)) },
      body: { kind: "text", text: pages[index]! },
    };
  },

  update(state, s, msg) {
    if (msg.type === "tap") return tapThread(state, s.threadId);
    if (msg.type !== "scroll" || isWorking(state.shell.threads.get(s.threadId)!)) return;
    const { replyId, pages, index } = paging(state, s);
    const next = Math.max(0, Math.min(pages.length - 1, index + (msg.edge === "bottom" ? 1 : -1)));
    return { state: replace(state, { ...s, page: { replyId, index: next } }), effects: [] };
  },

  alive: (state, s) => state.shell.threads.has(s.threadId),

  talksTo: (_state, s) => ({ kind: "thread", threadId: s.threadId }),

  wants(state, s) {
    const t = state.shell.threads.get(s.threadId)!;
    const watch: Effect = { type: "t3.subscribeThread", threadId: s.threadId };
    return [watch, ...(isWorking(t) ? [{ type: "clock" } as const] : [wantDigest(t.id)]), ...seeing(t)];
  },
};

/**
 * When each working thread's run started. The shell's `updatedAt` moves with every event, so the
 * start is the `updatedAt` of the update that took the thread from idle to working. A thread
 * already working in the first snapshot has no known start.
 */
export function trackRunStarts(prev: Shell, next: Shell, starts: ReadonlyMap<ThreadId, string>): ReadonlyMap<ThreadId, string> {
  if (prev === next) return starts;
  const out = new Map<ThreadId, string>();
  for (const t of next.threads.values()) {
    if (!isWorking(t)) continue;
    const before = prev.threads.get(t.id);
    const start = starts.get(t.id) ?? (prev.sequence >= 0 && !(before && isWorking(before)) ? t.updatedAt : undefined);
    if (start) out.set(t.id, start);
  }
  return out;
}
