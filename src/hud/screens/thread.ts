// Thread: while the agent works, a ticker of what it is doing. When it stops, its reply, outcome
// first, a page at a time. The body is one text container whose text changes, so every update
// is an upgrade in place.
import type { ActivityState, ThreadFeed, ThreadId, ThreadShell, ThreadStatus } from "../../t3/types.ts";
import { BODY, MAX_TEXT_BYTES } from "../page.ts";
import { attention, runStart, threadName, type Shell } from "../shell.ts";
import { seeing, tapThread } from "../open.ts";
import { replace, type Effect, type Screen, type ScreenModule, type State } from "../state.ts";
import { asciiLine, asciiOnly, fitWidth, outcomeFirst, paginate, stripMarkdown, wrap } from "../text.ts";

type Thread = Extract<Screen, { kind: "thread" }>;

const WORKING: ReadonlySet<ThreadStatus> = new Set(["preparing", "queued", "starting", "running", "waiting"]);
const working = (t: ThreadShell) => WORKING.has(t.status);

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
function ticker(t: ThreadShell, feed: ThreadFeed | undefined): string {
  const line = (s: string) => fitWidth(asciiLine(s), BODY.width);
  const lines = (feed?.activity ?? []).map((a) => line(MARKS[a.state] + a.label));
  const reply = feed?.reply;
  if (reply?.streaming) lines.push(line(`> ${wrap(asciiOnly(stripMarkdown(reply.text)), BODY.width).at(-1) ?? ""}`));
  const lead = ask(t).map(line);
  const shown = [...lead, ...lines.slice(-(BODY.lines - lead.length))];
  return shown.join("\n") || "Starting";
}

/**
 * The reply, the error or the pending request leading. With no reply, what it did. Now's cards
 * show it `brief`: a reply's HUD lines alone when it has them.
 */
export function replyText(t: ThreadShell, feed: ThreadFeed | undefined, brief = false): string {
  const error = t.lastError ?? [...(feed?.activity ?? [])].reverse().find((a) => a.state === "failed")?.label;
  const failed = t.status === "failed" ? [error ? `Failed: ${error}` : "Failed"] : [];
  const did = feed?.activity.map((a) => MARKS[a.state] + a.label).join("\n");
  const reply = !feed ? "(loading...)" : feed.reply ? outcomeFirst(feed.reply.text, brief) : did || "(no reply yet)";
  return asciiOnly([...ask(t), ...failed, reply].join("\n\n"));
}

function replyPages(t: ThreadShell, feed: ThreadFeed | undefined): { replyId: string; pages: string[] } {
  return { replyId: feed?.reply?.messageId ?? "", pages: paginate(replyText(t, feed), BODY.width, BODY.lines, MAX_TEXT_BYTES) };
}

function paging(state: State, s: Thread) {
  const t = state.shell.threads.get(s.threadId)!;
  const { replyId, pages } = replyPages(t, state.feeds.get(s.threadId));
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
    if (working(t)) {
      return {
        strip: { text: name, aside: aside(attention(t).glyph, elapsed(state, t)) },
        body: { kind: "text", text: ticker(t, state.feeds.get(t.id)) },
      };
    }
    const { pages, index } = paging(state, s);
    return {
      strip: { text: name, aside: aside(attention(t).glyph, pages.length > 1 ? `${index + 1}/${pages.length}` : "") },
      body: { kind: "text", text: pages[index]! },
    };
  },

  update(state, s, msg) {
    if (msg.type === "tap") return tapThread(state, s.threadId);
    if (msg.type !== "scroll" || working(state.shell.threads.get(s.threadId)!)) return;
    const { replyId, pages, index } = paging(state, s);
    const next = Math.max(0, Math.min(pages.length - 1, index + (msg.edge === "bottom" ? 1 : -1)));
    return { state: replace(state, { ...s, page: { replyId, index: next } }), effects: [] };
  },

  alive: (state, s) => state.shell.threads.has(s.threadId),

  talksTo: (_state, s) => ({ kind: "thread", threadId: s.threadId }),

  wants(state, s) {
    const t = state.shell.threads.get(s.threadId)!;
    const watch: Effect = { type: "t3.subscribeThread", threadId: s.threadId };
    return [watch, ...(working(t) ? [{ type: "clock" } as const] : []), ...seeing(t)];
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
    if (!working(t)) continue;
    const before = prev.threads.get(t.id);
    const start = starts.get(t.id) ?? (prev.sequence >= 0 && !(before && working(before)) ? t.updatedAt : undefined);
    if (start) out.set(t.id, start);
  }
  return out;
}
