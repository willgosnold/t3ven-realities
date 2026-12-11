// A thread's conversation for the Thread screen's reader: the window the feed holds, the older
// pages read while the screen is open, and the entries the reader steps through. Pure.
import type { HistoryPage, RunId, Said, ThreadFeed } from "./types.ts";

/** The older pages read for one thread while its screen is open. */
export interface Earlier {
  /** Messages older than the feed's window, oldest first. */
  said: Said[];
  /**
   * The window message the pages lead up to: the window's first when the first page came. Gone
   * from the window, the pages no longer join it, and the window's own cursor applies again.
   */
  joins: string | null;
  /** T3's cursor for the page before `said`. Null: they reach the first message. */
  older: string | null;
  /** The cursor whose read failed. A swipe back clears it, which asks again. */
  failed: string | null;
}

/** What is held of a thread's conversation, oldest first, and the cursor for what comes before. */
export interface Held {
  said: Said[];
  older: string | null;
  /** The read of `older` failed. */
  failed: boolean;
}

const joined = (feed: ThreadFeed, earlier: Earlier | undefined): Earlier | undefined =>
  earlier && (earlier.joins === null || feed.conversation.some((s) => s.id === earlier.joins)) ? earlier : undefined;

export function held(feed: ThreadFeed, earlier?: Earlier): Held {
  const pages = joined(feed, earlier);
  const window = new Set(feed.conversation.map((s) => s.id));
  const older = pages ? pages.older : feed.older;
  return {
    said: [...(pages?.said.filter((s) => !window.has(s.id)) ?? []), ...feed.conversation],
    older,
    failed: older !== null && earlier?.failed === older,
  };
}

/**
 * The pages after the read of `cursor` came back: `page`, or null when it failed. A page goes
 * before what is held only when it is the page before it; any other is stale and changes nothing.
 */
export function withPage(earlier: Earlier | undefined, feed: ThreadFeed, cursor: string, page: HistoryPage | null): Earlier | undefined {
  const now = held(feed, earlier);
  if (cursor !== now.older) return earlier;
  const base = joined(feed, earlier) ?? { said: [], joins: feed.conversation[0]?.id ?? null, older: cursor, failed: null };
  if (!page) return { ...base, failed: cursor };
  const known = new Set(now.said.map((s) => s.id));
  return { ...base, said: [...page.said.filter((s) => !known.has(s.id)), ...base.said], older: page.older, failed: null };
}

/**
 * What the reader steps through, oldest first: every message sent to the agent, and each turn's
 * last reply with words in it. A turn is a run; history a moved thread brought has no runs, so
 * there a turn is the replies since the last message sent. The running turn's replies stay out:
 * the ticker shows them.
 */
export function entries(said: readonly Said[], activeRunId: RunId | null): Said[] {
  const turn = new Map<Said, string>();
  let since = "";
  for (const s of said) {
    if (s.by !== "agent") since = s.id;
    else turn.set(s, s.runId ?? `moved:${since}`);
  }
  const last = new Map<string, Said>();
  for (const [s, key] of turn) if (s.text.trim() && !(activeRunId !== null && s.runId === activeRunId)) last.set(key, s);
  return said.filter((s) => (s.by === "agent" ? last.get(turn.get(s)!) === s : s.text.trim() !== ""));
}
