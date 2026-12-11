import { describe, expect, test } from "bun:test";
import { emptyFeed } from "../../t3/feed.ts";
import type { Activity, Said, ShellItem, ThreadFeed, ThreadShell } from "../../t3/types.ts";
import { update, view } from "../loop.ts";
import { grid, layout, patch, type Page } from "../page.ts";

const { body: BODY, maxText: MAX_TEXT_BYTES } = grid(G2);
import { initialState, type Effect, type Msg, type State } from "../state.ts";
import { wrap } from "../text.ts";
import { labels, openFromNow } from "./fixtures.ts";
import { G2 } from "../../surface/profile.ts";

const thread = (over: Partial<ThreadShell> = {}): ThreadShell => ({
  id: "a",
  projectId: "p1",
  title: "refactor billing",
  status: "idle",
  pendingRuntimeRequest: null,
  lastError: null,
  updatedAt: "2026-01-01T00:00:00.000Z",
  settledAt: null,
  settledOverride: null,
  archivedAt: null,
  parentThreadId: null,
  ...over,
});
const snapshot = (seq: number, threads: ThreadShell[]): Msg => ({
  type: "t3.shell",
  items: [{ kind: "snapshot", snapshotSequence: seq, threads, archivedThreads: [], projects: [{ id: "p1", title: "web" }], enrichment: false }],
});
const updated = (seq: number, t: ThreadShell): Msg => ({
  type: "t3.shell",
  items: [{ kind: "thread.updated", sequence: seq, location: "active", thread: t } satisfies ShellItem],
});
const feed = (over: Partial<ThreadFeed> = {}): Msg => ({ type: "t3.thread", feed: { ...emptyFeed("a"), synchronized: true, ...over } });
const act = (label: string, state: Activity["state"] = "done"): Activity => ({ id: label, label, state });
const reply = (text: string, messageId = "m1") => ({ reply: { messageId, text, streaming: false, createdAt: "2026-01-01T00:00:00Z" } });

/** A msg, or msgs that depend on the state they start from, such as `openFromNow`. */
type Input = Msg | ((state: State) => Msg[]);

function run(state: State, ...inputs: Input[]): { state: State; effects: Effect[] } {
  const effects: Effect[] = [];
  for (const input of inputs) {
    for (const msg of typeof input === "function" ? input(state) : [input]) {
      const step = update(state, msg);
      state = step.state;
      effects.push(...step.effects);
    }
  }
  return { state, effects };
}
const open = (id: string) => (state: State) => openFromNow(state, id);
/** The thread open on the glasses, from a snapshot holding `t`. */
const opened = (t: ThreadShell, ...msgs: Msg[]) =>
  run(initialState(), snapshot(10, [t]), open("a"), ...msgs);
const textOf = (page: Page) => (page.body.kind === "text" ? page.body.text : "");
const bottom: Msg = { type: "scroll", edge: "bottom" };
const top: Msg = { type: "scroll", edge: "top" };
const watch: Effect = { type: "t3.subscribeThread", threadId: "a" };

describe("thread: subscription", () => {
  test("watches the thread while its screen is on top, and cancels on leaving", () => {
    const open = opened(thread());
    expect(open.effects).toContainEqual(watch);
    expect(run(open.state, feed()).effects).toEqual([]);
    expect(run(open.state, { type: "double" }).effects).toContainEqual({ type: "cancel", effect: watch });
  });

  test("a working thread also wants the clock, and drops it when the run ends", () => {
    const open = opened(thread({ status: "running" }));
    expect(open.effects).toContainEqual(watch);
    expect(open.effects).toContainEqual({ type: "clock" });
    expect(run(open.state, updated(11, thread({ status: "completed" }))).effects).toContainEqual({ type: "cancel", effect: { type: "clock" } });
  });

  test("a run that ends while the thread is on screen counts as seen, as in T3 Code", () => {
    const done = thread({ status: "completed", unseen: "finished", updatedAt: "2026-01-01T00:05:00.000Z" });
    const ended = run(opened(thread({ status: "running" })).state, updated(11, done));
    expect(ended.effects).toContainEqual({ type: "t3.visit", threadId: "a", at: done.updatedAt });
    expect(run(ended.state, updated(12, { ...done, unseen: null, lastVisitedAt: done.updatedAt })).effects).toEqual([{ type: "cancel", effect: { type: "t3.visit", threadId: "a", at: done.updatedAt } }]);
  });

  test("a screen pushed on top cancels the watch, and coming back watches again", () => {
    const pending = thread({ status: "waiting", pendingRuntimeRequest: { id: "r1", kind: "command", blocking: true } });
    const onApprove = run(opened(pending).state, { type: "tap", target: null });
    expect(onApprove.effects).toContainEqual({ type: "cancel", effect: watch });
    expect(run(onApprove.state, { type: "double" }).effects).toContainEqual(watch);
  });
});

describe("thread: working", () => {
  const working = thread({ status: "running" });

  test("a ticker of the latest activity, newest last, the running line marked", () => {
    const { state } = opened(working, feed({ status: "running", activity: [act("Read src/a.ts"), act("Run: pnpm test", "running")] }));
    expect(textOf(view(state))).toBe("Read src/a.ts\n> Run: pnpm test");
  });

  test("a steer lands as a You: line", () => {
    const before = feed({ status: "running", activity: [act("Run: sleep 5", "running")] });
    const after = feed({ status: "running", activity: [act("Run: sleep 5"), act("You: also add a test"), act("Edit src/b.ts", "running")] });
    const { state } = opened(working, before, after);
    expect(textOf(view(state)).split("\n")).toEqual(["Run: sleep 5", "You: also add a test", "> Edit src/b.ts"]);
  });

  test("keeps the newest lines that fit, one screen line each", () => {
    const many = Array.from({ length: 8 }, (_, i) => act(`Run: step ${i + 1} ${"x".repeat(200)}`));
    const lines = textOf(view(opened(working, feed({ activity: many })).state)).split("\n");
    expect(lines.length).toBe(Math.min(8, BODY.lines));
    expect(lines.at(-1)).toStartWith("Run: step 8");
    expect(lines.every((l) => wrap(l, BODY.width).length === 1)).toBe(true);
  });

  test("a streaming reply shows its latest line under the ticker", () => {
    const streaming = { reply: { messageId: "m", text: "First para.\n\nNow **writing** the end", streaming: true, createdAt: "" } };
    const text = textOf(view(opened(working, feed({ activity: [act("Run: x")], ...streaming })).state));
    expect(text).toBe("Run: x\n> Now writing the end");
  });

  test("what waits on the operator leads in plain words, with no hint footer", () => {
    const asking = thread({ status: "waiting", pendingRuntimeRequest: { id: "r", kind: "command", blocking: true } });
    const text = textOf(view(opened(asking, feed({ activity: [act("Read a")] })).state));
    expect(text).toBe("Waiting for your OK to run a command\nRead a");
  });

  test("activity updates and the run ending change text only, so the glasses upgrade in place", () => {
    const a = opened(working, feed({ activity: [act("Run: a", "running")] })).state;
    const b = run(a, feed({ activity: [act("Run: a"), act("Run: b", "running")] })).state;
    const done = run(b, updated(11, thread({ status: "completed" })), feed(reply("All done."))).state;
    expect(patch(layout(view(a), G2), layout(view(b), G2)).kind).toBe("upgrade");
    expect(patch(layout(view(b), G2), layout(view(done), G2)).kind).toBe("upgrade");
  });
});

describe("thread: strip", () => {
  test("project and title, then the glyph and the time since the run started", () => {
    const idle = thread({ updatedAt: "2026-01-01T00:00:00.000Z" });
    const start = run(initialState(), snapshot(10, [idle]), updated(11, thread({ status: "running", updatedAt: "2026-01-01T00:01:00.000Z" }))).state;
    const later = run(start, updated(12, thread({ status: "running", updatedAt: "2026-01-01T00:04:00.000Z" })));
    const { state } = run(later.state, open("a"), { type: "clock", now: Date.parse("2026-01-01T00:05:30Z") });
    expect(view(state).strip).toEqual({ text: "web: refactor billing", aside: "> 4m" });
  });

  test("a run already going when the HUD connected counts from T3's own start time", () => {
    const t = thread({ status: "running", latestRunStartedAt: "2026-01-01T00:20:00.000Z" });
    const { state } = opened(t, { type: "clock", now: Date.parse("2026-01-01T01:00:00Z") });
    expect(view(state).strip?.aside).toBe("> 40m");
  });

  test("a run already going with no start time shows the glyph alone", () => {
    const { state } = opened(thread({ status: "running" }), { type: "clock", now: Date.parse("2026-01-01T01:00:00Z") });
    expect(view(state).strip?.aside).toBe(">");
  });
});

describe("thread: outcome", () => {
  test("the reply leads, Markdown stripped, from the top", () => {
    const md = "## Done\nFixed **the redirect** in `auth.ts`. See [docs](http://x.y).";
    const { state } = opened(thread({ status: "completed" }), feed(reply(md)));
    expect(textOf(view(state))).toBe("Done\nFixed the redirect in auth.ts. See docs.");
    expect(view(state).strip).toEqual({ text: "web: refactor billing", aside: "" });
  });

  test("a HUD block leads without its label, then a blank line and the rest of the reply", () => {
    const md = "I traced it to the callback handler.\n\nHUD:\n**Redirect loop fixed**\n12 auth tests pass";
    const { state } = opened(thread({ status: "completed" }), feed(reply(md)));
    expect(textOf(view(state))).toBe("Redirect loop fixed\n12 auth tests pass\n\nI traced it to the callback handler.");
  });

  test("a failed thread leads with its error", () => {
    const failed = thread({ status: "failed", unseen: "failed", lastError: "Provider crashed" });
    const text = textOf(view(opened(failed, feed(reply("Partial work."))).state));
    expect(text).toBe("Failed: Provider crashed\n\nPartial work.");
    expect(view(opened(failed, feed(reply("x"))).state).strip?.aside).toBe("x");
  });

  test("with no reply, it shows what the agent did", () => {
    const failed = thread({ status: "failed", lastError: "pnpm install failed" });
    const text = textOf(view(opened(failed, feed({ activity: [act("Edit ci.yml"), act("Run: pnpm install", "failed")] })).state));
    expect(text).toBe("Failed: pnpm install failed\n\nEdit ci.yml\nx Run: pnpm install");
  });

  test("before the feed arrives it says so", () => {
    expect(textOf(view(opened(thread()).state))).toBe("Loading...");
    expect(textOf(view(opened(thread(), feed()).state))).toBe("No reply yet");
  });
});

describe("thread: paging", () => {
  const long = Array.from({ length: 30 }, (_, i) => `Paragraph ${i + 1}. ${"word ".repeat(12 + (i % 5) * 9).trim()}`).join("\n\n");
  const reading = () => opened(thread({ status: "completed" }), feed(reply(long))).state;
  const pageOf = (s: State) => view(s).strip?.aside;

  test("pages fit the screen and the byte cap, break on line ends, and cover the whole reply", () => {
    let state = reading();
    const total = Number(pageOf(state)!.split("/")[1]);
    expect(total).toBeGreaterThan(3);
    const pages: string[] = [];
    for (let i = 0; i < total; i++, state = run(state, bottom).state) pages.push(textOf(view(state)));
    for (const p of pages) {
      expect(p.length).toBeLessThanOrEqual(MAX_TEXT_BYTES);
      expect(wrap(p, BODY.width).length).toBeLessThanOrEqual(BODY.lines);
      expect(p).toBe(p.trim());
    }
    expect(pages.join("\n").split("\n").filter(Boolean)).toEqual(wrap(long, BODY.width).filter(Boolean));
  });

  test("scroll at the bottom shows the next page, at the top the previous, and stops at the ends", () => {
    const first = reading();
    expect(pageOf(first)).toMatch(/^1\/\d+$/);
    // Nothing before this reply, and T3 has no more: the reader's edge says so.
    expect(textOf(view(run(first, top).state))).toBe("Start of thread");
    const second = run(first, bottom).state;
    expect(pageOf(second)).toMatch(/^2\//);
    expect(textOf(view(second))).not.toBe(textOf(view(first)));
    expect(textOf(view(run(second, top).state))).toBe(textOf(view(first)));
    const total = Number(pageOf(first)!.split("/")[1]);
    const end = run(first, ...Array.from({ length: total + 2 }, () => bottom)).state;
    expect(pageOf(end)).toBe(`${total}/${total}`);
  });

  test("a new reply starts at its first page", () => {
    const second = run(reading(), bottom).state;
    expect(pageOf(run(second, feed(reply(long + "\n\nMore.", "m2"))).state)).toMatch(/^1\//);
  });

  test("paging is a text upgrade, not a rebuild", () => {
    const first = reading();
    expect(patch(layout(view(first), G2), layout(view(run(first, bottom).state), G2)).kind).toBe("upgrade");
  });
});

describe("thread: reading back through the conversation", () => {
  const HOUR = 3_600_000;
  const NOW = Date.parse("2026-01-01T12:00:00Z");
  const at = (hoursAgo: number) => new Date(NOW - hoursAgo * HOUR).toISOString();
  const said = (id: string, by: Said["by"], text: string, runId: string | null, hoursAgo: number): Said => ({ id, by, text, runId, at: at(hoursAgo) });
  const CONVERSATION: Said[] = [
    said("u1", "you", "Find why the export drops rows." + "", "r1", 5),
    said("a1", "agent", "The export dropped rows with an empty region.", "r1", 4.9),
    said("u2", "sent", "Add a test for it.", "r2", 3),
    said("a2", "agent", "Test added.", "r2", 2.9),
    said("u3", "you", "Ship it.", "r3", 2),
    said("a3", "agent", "Shipped.", "r3", 1.9),
  ];
  const latest = reply("Shipped.", "a3");
  const settled = (over: Partial<ThreadFeed> = {}) => feed({ ...latest, conversation: CONVERSATION, ...over });
  const page = (s: Said[], older: string | null) => ({ said: s, older });
  const history = (cursor: string, p: { said: Said[]; older: string | null } | null): Msg => ({ type: "t3.history", threadId: "a", cursor, page: p });
  const reads = (effects: Effect[]) => effects.filter((e) => e.type === "t3.history");
  const clock: Msg = { type: "clock", now: NOW };
  const back = (n: number) => Array.from({ length: n }, () => top);
  const on = (n: number) => Array.from({ length: n }, () => bottom);

  test("opening reads no history, however much T3 says there is", () => {
    const { state, effects } = opened(thread(), settled({ older: "c1" }), settled({ older: "c1", sequence: 2 }));
    expect(reads(effects)).toEqual([]);
    expect(textOf(view(state))).toContain("Shipped.");
  });

  test("back opens each entry before the reply on its first page, words sent led by who sent them", () => {
    const { state } = opened(thread(), settled(), clock);
    const texts = [1, 2, 3, 4, 5].map((n) => textOf(view(run(state, ...back(n)).state)));
    expect(texts).toEqual(["You: Ship it.", "Test added.", "From agent: Add a test for it.", "The export dropped rows with an empty region.", "You: Find why the export drops rows."]);
    expect(textOf(view(run(state, ...back(6)).state))).toBe("Start of thread");
    expect(textOf(view(run(state, ...back(9)).state))).toBe("Start of thread");
  });

  test("on reads forward again, and past the newest entry returns to the reply", () => {
    const { state } = opened(thread(), settled(), clock);
    const back3 = run(state, ...back(3)).state;
    expect(textOf(view(run(back3, ...on(2)).state))).toBe("You: Ship it.");
    expect(textOf(view(run(back3, ...on(3)).state))).toBe(textOf(view(state)));
  });

  test("an older entry's strip says how old it is and which page, and still names the machine", () => {
    const long = Array.from({ length: 30 }, (_, i) => `Line ${i + 1} of the long answer about the export.`).join("\n");
    const conversation = [...CONVERSATION.slice(0, 3), said("a2", "agent", long, "r2", 2.9), ...CONVERSATION.slice(4)];
    const onLaptop: Msg = { ...snapshot(10, [thread()]), machine: { id: "env-laptop", label: "laptop" } } as Msg;
    const { state } = run(initialState(), onLaptop, open("a"), settled({ conversation }), clock);
    const older = run(state, ...back(2)).state;
    expect(view(older).strip?.aside).toMatch(/^2h 1\/\d+ laptop$/);
    expect(view(run(older, bottom).state).strip?.aside).toMatch(/^2h 2\/\d+ laptop$/);
    expect(view(state).strip?.aside).toBe("laptop");
  });

  test("near the oldest entry held it reads the page before it, once, and not before", () => {
    const { state } = opened(thread(), settled({ older: "c1" }), clock);
    expect(reads(run(state, ...back(2)).effects)).toEqual([]);
    const near = run(state, ...back(3));
    expect(reads(near.effects)).toEqual([{ type: "t3.history", threadId: "a", cursor: "c1" }]);
    expect(reads(run(near.state, ...back(2)).effects)).toEqual([]);
  });

  test("outrunning the read, the edge says so, and the entry lands in place", () => {
    const { state } = opened(thread(), settled({ older: "c1" }), clock);
    const edge = run(state, ...back(6)).state;
    expect(textOf(view(edge))).toBe("Loading earlier...");
    const older = [said("u0", "you", "Look at the export.", "r0", 6.2), said("a0", "agent", "It is in export.ts.", "r0", 6.1)];
    const landed = run(edge, history("c1", page(older, "c0")));
    expect(textOf(view(landed.state))).toBe("It is in export.ts.");
    expect(view(landed.state).strip?.aside).toBe("6h");
    expect(textOf(view(run(landed.state, top).state))).toBe("You: Look at the export.");
    expect(reads(landed.effects)).toEqual([{ type: "t3.history", threadId: "a", cursor: "c0" }]);
  });

  test("at the first message it says Start of thread, and reads no more", () => {
    const { state } = opened(thread(), settled({ older: "c1" }), clock);
    const edge = run(state, ...back(6), history("c1", page([], null))).state;
    const more = run(edge, ...back(3));
    expect(textOf(view(more.state))).toBe("Start of thread");
    expect(reads(more.effects)).toEqual([]);
  });

  test("a failed read says so in plain words, and a swipe back asks again", () => {
    const { state } = opened(thread(), settled({ older: "c1" }), clock);
    const failed = run(state, ...back(6), history("c1", null));
    expect(textOf(view(failed.state))).toBe("Could not load earlier messages.\nSwipe back to try again.");
    const again = run(failed.state, top);
    expect(reads(again.effects)).toEqual([{ type: "t3.history", threadId: "a", cursor: "c1" }]);
    expect(textOf(view(again.state))).toBe("Loading earlier...");
  });

  test("the entry on screen stays while new turns land, a reply grows, and a snapshot brings the window again", () => {
    const { state } = opened(thread(), settled({ older: "c1" }), clock);
    const reading = run(state, ...back(4)).state;
    const shown = textOf(view(reading));
    const more = [...CONVERSATION, said("u4", "you", "One more thing.", "r4", 0.1), said("a4", "agent", "Done", "r4", 0)];
    const grown = more.map((s) => (s.id === "a4" ? { ...s, text: "Done too." } : s));
    const after = run(reading, feed({ ...reply("Done", "a4"), conversation: more }), feed({ ...reply("Done too.", "a4"), conversation: grown, older: "c1", sequence: 9 })).state;
    expect(textOf(view(after))).toBe(shown);
    expect(view(after).strip?.aside).toBe("4h");
  });

  test("while the thread works, back leaves the ticker for the newest entry behind it, and on returns to it", () => {
    const working = thread({ status: "running" });
    const conversation = [...CONVERSATION, said("u4", "you", "Now the import.", "r4", 0.1), said("a4", "agent", "Look", "r4", 0)];
    const { state } = opened(working, feed({ status: "running", activeRunId: "r4", activity: [act("Read src/import.ts", "running")], ...reply("Look", "a4"), conversation }), clock);
    const behind = run(state, top).state;
    expect(textOf(view(behind))).toBe("You: Now the import.");
    expect(textOf(view(run(behind, top).state))).toBe("Shipped.");
    expect(textOf(view(run(behind, bottom).state))).toBe("> Read src/import.ts");
  });

  test("leaving the thread drops the pages it read", () => {
    const { state } = opened(thread(), settled({ older: "c1" }), clock);
    const landed = run(state, ...back(6), history("c1", page([said("u0", "you", "Look.", "r0", 6)], null))).state;
    expect(landed.histories.size).toBe(1);
    expect(run(landed, { type: "double" }).state.histories.size).toBe(0);
  });

  test("Actions lead with Latest on an older entry, which returns to the reply", () => {
    const { state } = opened(thread(), settled(), clock);
    expect(labels(view(run(state, { type: "tap", target: null }).state))[0]).toBe("Talk");
    const menu = run(state, ...back(3), { type: "tap", target: null }).state;
    expect(labels(view(menu))[0]).toBe("Latest");
    const home = run(menu, { type: "tap", target: { kind: "latest", threadId: "a" } }).state;
    expect(home.nav.at(-1)).toEqual({ kind: "thread", threadId: "a" });
    expect(textOf(view(home))).toBe(textOf(view(state)));
  });
});

test("thread: a read that fails while the reader is still on entries waits for the edge to be retried", () => {
  const HOUR = 3_600_000;
  const said = (id: string, by: Said["by"], text: string): Said => ({ id, by, text, runId: `r-${id}`, at: new Date(Date.parse("2026-01-01T00:00:00Z") - HOUR).toISOString() });
  const conversation = [said("u1", "you", "One."), said("a1", "agent", "Two."), said("u2", "you", "Three."), said("a2", "agent", "Four.")];
  const { state } = opened(thread(), feed({ ...reply("Four.", "a2"), conversation, older: "c1" }));
  const failed = run(state, top, { type: "t3.history", threadId: "a", cursor: "c1", page: null }).state;
  const onward = run(failed, top);
  expect(onward.effects.filter((e) => e.type === "t3.history")).toEqual([]);
  expect(textOf(view(run(onward.state, top, top).state))).toBe("Could not load earlier messages.\nSwipe back to try again.");
});
