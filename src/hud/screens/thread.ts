// Thread: while the agent works, a ticker of what it is doing. When it stops, its reply, outcome
// first, a page at a time. Swiping back reads the conversation before it, one entry at a time,
// older pages read only as the reader nears them (./reader.ts). The body is one text container
// whose text changes, so every update is an upgrade in place.
import type { ActivityState, Said, ThreadFeed, ThreadId, ThreadShell } from "../../t3/types.ts";
import { entries, held, type Held } from "../../t3/conversation.ts";
import { depth, place, step, type Shelf } from "../reader.ts";
import { digestLines } from "../../digest/digest.ts";
import { factsLine } from "../facts.ts";
import { grid, type Grid } from "../page.ts";
import { attention, isWorking, machineTag, runStart, threadName, type Shell } from "../shell.ts";
import { seeing, tapThread } from "../open.ts";
import { replace, wantDigest, type Effect, type Screen, type ScreenModule, type State } from "../state.ts";
import { ago, foldLine, fitWidth, fold, outcomeFirst, paginate, stripMarkdown, wrap } from "../text.ts";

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
function replyPages(t: ThreadShell, feed: ThreadFeed | undefined, digest: readonly string[] | null, g: Grid): string[] {
  const text = [factsLine(t, g.body.width), replyText(t, feed, false, g.glyphs, digest)].filter(Boolean).join("\n\n");
  return paginate(text, g.body.width, g.body.lines, g.maxText);
}

const LEAD: Record<Said["by"], string> = { you: "You: ", sent: "From agent: ", agent: "" };

/** An older entry in pages: a reply outcome first, words sent to the agent led by who sent them. */
function entryPages(e: Said, g: Grid): string[] {
  const text = e.by === "agent" ? outcomeFirst(e.text, false) : LEAD[e.by] + e.text.trim();
  return paginate(fold(text, g.glyphs), g.body.width, g.body.lines, g.maxText);
}

/** What the reader's edge says: the read under way, the read that failed, or that there is nothing before. */
function edgeText(h: Held): string {
  if (h.failed) return "Could not load earlier messages.\nSwipe back to try again.";
  return h.older ? "Loading earlier..." : "Start of thread";
}

const NOTHING: Held = { said: [], older: null, failed: false };

/** The thread's conversation as the reader steps through it: the entries before the latest, oldest first. */
function shelved(state: State, s: Thread) {
  const t = state.shell.threads.get(s.threadId)!;
  const feed = state.feeds.get(t.id);
  const h = feed ? held(feed, state.histories.get(t.id)) : NOTHING;
  const working = isWorking(t);
  // The latest shows the newest reply once the run stops, so it is not an entry before it.
  const replyId = working ? "" : (feed?.reply?.messageId ?? "");
  const list = entries(h.said, feed?.activeRunId ?? null).filter((e) => working || e.id !== replyId);
  return { t, feed, h, working, replyId, list };
}

/** Where the reader stands, with the pages of what it stands on, each laid out once. */
function reading(state: State, s: Thread) {
  const r = shelved(state, s);
  const g = grid(state.profile);
  const byId = new Map(r.list.map((e) => [e.id, e]));
  const laid = new Map<string | null, string[]>();
  const pagesOf = (id: string | null): string[] => {
    let pages = laid.get(id);
    if (!pages) {
      pages = id !== null ? entryPages(byId.get(id)!, g) : r.working ? [""] : replyPages(r.t, r.feed, digestLines(r.t, state.digests.get(r.t.id)), g);
      laid.set(id, pages);
    }
    return pages;
  };
  const shelf: Shelf = { ids: r.list.map((e) => e.id), replyId: r.replyId, pages: (id) => pagesOf(id).length };
  return { ...r, g, byId, pagesOf, shelf, spot: place(s.spot, shelf) };
}

/** `4m`, `1h5m`, or nothing when the HUD did not see the run start. */
function elapsed(state: State, t: ThreadShell): string {
  const start = runStart(t, state.runStarts);
  if (!start || !state.now) return "";
  const m = Math.max(0, Math.floor((state.now - Date.parse(start)) / 60_000));
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h${m % 60}m`;
}

const aside = (...parts: string[]) => parts.map((p) => p.trim()).filter(Boolean).join(" ");
const pageOf = (page: number, pages: number) => (pages > 1 ? `${page + 1}/${pages}` : "");

/** How far from the oldest entry held the reader may come before the page before it is read. */
const READ_AHEAD = 2;

export const thread: ScreenModule<Thread> = {
  view(state, s) {
    const r = reading(state, s);
    const { t, spot } = r;
    const name = threadName(state.shell, t);
    const strip = (...where: string[]) => ({ text: name, aside: aside(attention(t).glyph, ...where, machineTag(t)) });
    if (spot.kind === "edge") return { strip: strip(), body: { kind: "text", text: edgeText(r.h) } };
    if (spot.kind === "entry") {
      // An older entry says how old it is, so it is never taken for the latest.
      const pages = r.pagesOf(spot.id);
      const age = state.now ? ago(r.byId.get(spot.id)!.at, state.now) : "";
      return { strip: strip(age, pageOf(spot.page, pages.length)), body: { kind: "text", text: pages[spot.page]! } };
    }
    if (r.working) return { strip: strip(elapsed(state, t)), body: { kind: "text", text: ticker(t, r.feed, r.g) } };
    const pages = r.pagesOf(null);
    return { strip: strip(pageOf(spot.page, pages.length)), body: { kind: "text", text: pages[spot.page]! } };
  },

  update(state, s, msg) {
    if (msg.type === "tap") return tapThread(state, s.threadId);
    if (msg.type !== "scroll") return;
    const r = reading(state, s);
    const dir = msg.edge === "bottom" ? "on" : "back";
    // On the edge that says a read failed, a swipe back asks again.
    const earlier = state.histories.get(s.threadId);
    const retry = dir === "back" && r.spot.kind === "edge" && r.h.failed && earlier;
    const histories = retry ? new Map(state.histories).set(s.threadId, { ...earlier, failed: null }) : state.histories;
    return { state: replace({ ...state, histories }, { ...s, spot: step(r.spot, dir, r.shelf) }), effects: [] };
  },

  alive: (state, s) => state.shell.threads.has(s.threadId),

  talksTo: (_state, s) => ({ kind: "thread", threadId: s.threadId }),

  /**
   * The feed always; the clock while it works or an older entry shows its age; the digest once it
   * stops. The page before the oldest entry held only once the reader comes near it, never on opening.
   */
  wants(state, s) {
    const { t, h, list } = shelved(state, s);
    const watch: Effect = { type: "t3.subscribeThread", threadId: s.threadId };
    const d = depth(s.spot, list.map((e) => e.id));
    const earlier: Effect[] = d !== null && d <= READ_AHEAD && h.older && !h.failed ? [{ type: "t3.history", threadId: t.id, cursor: h.older }] : [];
    const clock: Effect[] = isWorking(t) || d !== null ? [{ type: "clock" }] : [];
    return [watch, ...clock, ...(isWorking(t) ? [] : [wantDigest(t)]), ...earlier, ...seeing(t)];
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
