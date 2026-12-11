// Every screen in every state that matters, built from fixtures through the real update. The dev
// page `dev/sheet.html` paints one by name and `scripts/sheet.ts` shoots them all into one sheet.
// A new screen or state is a new row. Rows paint on pocket's profile, the HUD the operator uses
// today, with every answer true; `now-g2` shows the G2's own starting answers.
import type { Question, Said, ThreadFeed, ThreadShell } from "../t3/types.ts";
import { update } from "../hud/loop.ts";
import type { CheckStep } from "../hud/check.ts";
import { G2, POCKET, type Profile } from "../surface/profile.ts";
import type { Spot } from "../hud/reader.ts";
import { MIN, T0, approving, asking, failed, finished, iso, live, readOf, run, thread, working } from "../hud/screens/fixtures.ts";
import { deck, stoppedAt } from "../hud/shell.ts";
import { initialState, push, replace, top, type Destination, type Msg, type Screen, type State, type TakePhase } from "../hud/state.ts";

export interface SheetState {
  name: string;
  label: string;
  /** The profile it paints on. Absent: pocket's. */
  profile?: Profile;
  state(): State;
}

const migration: Question = {
  id: "q1",
  header: "Migration",
  question: "Squash the two migrations into one, or keep them separate?",
  options: [
    { label: "Squash", value: "squash", description: "One migration, simpler history" },
    { label: "Keep separate", value: "keep", description: "Easier to roll back one" },
  ],
  multiSelect: false,
  allowCustomAnswer: true,
};

const longQuestion: Question = {
  ...migration,
  question:
    "The tax tables changed in March. Should the backfill recompute every invoice since January with the new rates, or only the ones issued after the change, leaving the older invoices as they were billed?",
};

const OAUTH_REPLY = [
  "I traced the loop to the callback handler.",
  "",
  "HUD: Redirect loop fixed.",
  "The callback kept the old state param.",
  "12 auth tests pass.",
  "Ready for review.",
].join("\n");

const LONG_REPLY = [
  "HUD: Billing refactor done.",
  "Tax rounding moved into invoice.ts.",
  "Zero tax case has a test now.",
  "All 48 billing tests pass.",
  "",
  "## What changed",
  "",
  "- `invoice.ts` owns rounding. It rounds once, at the end, half to even, which matches what the accountants asked for in the ticket.",
  "- `tax.ts` returns exact cents and no longer rounds per line.",
  "- A new test covers an invoice whose every line is tax exempt.",
  "",
  "## Not done",
  "",
  "The CSV export still rounds per line. It is used by one report and I left it alone.",
].join("\n");

const ask = asking("ask", { title: "which migration first", updatedAt: iso(T0 - 2 * MIN) });
const allow = approving("allow");
const broke = failed("broke", {
  projectId: "remnant",
  title: "split the scheduler",
  lastError: "pnpm test exited 1: 3 tests failed in scheduler.test.ts",
  updatedAt: iso(T0 - 25 * MIN),
});
const oauth = finished("oauth", {
  projectId: "api",
  title: "fix oauth redirect",
  updatedAt: iso(T0 - 12 * MIN),
  latestRunId: "run-oauth",
  pullRequest: { number: 12, state: "open", checks: "passing", diff: { additions: 120, deletions: 30, files: 4 } },
});
const longTitle = finished("long", {
  title: "migrate the billing exports to the new warehouse schema and backfill March",
  updatedAt: iso(T0 - 40 * MIN),
});
const seen = thread("seen", { projectId: "api", title: "bump the node version", status: "completed", updatedAt: iso(T0 - 3 * 60 * MIN) });
const billing = working("billing", 4, { title: "refactor billing" });
const docs = working("docs", 22, { projectId: "api", title: "write the rate limit docs" });
const t3po = working("t3po", 1, { projectId: "none", title: "T-3PO", tags: ["T-3PO"] });

const feed = (t: ThreadShell, over: Partial<ThreadFeed>): ThreadFeed => ({ ...readOf(t, ""), reply: null, ...over });
const ticker = feed(billing, {
  activity: [
    { id: "1", label: "Read src/billing/tax.ts", state: "done" },
    { id: "2", label: "Edit src/billing/invoice.ts", state: "done" },
    { id: "3", label: "Run: pnpm test billing", state: "failed" },
    { id: "4", label: "Edit src/billing/tax.ts", state: "done" },
    { id: "5", label: "Run: pnpm test billing", state: "running" },
  ],
});

const msgs = (state: State, ...m: Msg[]) => run(state, ...m).state;

/** The conversation before `seen`'s reply, oldest first, which the reader steps back through. */
const said = (id: string, by: Said["by"], text: string, hoursAgo: number): Said => ({ id, by, text, runId: `r-${id}`, at: iso(T0 - hoursAgo * 60 * MIN) });
const EARLIER: Said[] = [
  said("s1", "you", "Bump node to 24 everywhere: CI, the Dockerfile and the engines field. Keep the lockfile change separate so it is easy to review on its own.", 5),
  said("s2", "agent", LONG_REPLY, 4.8),
  said("s3", "sent", "Run the whole suite on node 24 before you stop.", 4),
  said("s4", "agent", "All 312 tests pass on node 24.", 3.9),
  said("s5", "you", "Ship it.", 3.2),
];
const conversed: Msg = { type: "t3.thread", feed: { ...readOf(seen, "HUD: Node 24 everywhere.\nCI is green."), conversation: [...EARLIER, said("m-seen", "agent", "HUD: Node 24 everywhere.\nCI is green.", 3)], older: "c1" } };
/** The Thread screen on `seen`, its reader at `spot`, after `then`. */
const reading = (spot: Spot, ...then: Msg[]) =>
  msgs(over(msgs(full(), conversed), { kind: "thread", threadId: seen.id, spot }), ...then);
const readMsg = (t: ThreadShell, reply: string): Msg => ({ type: "t3.read", threadId: t.id, stop: stoppedAt(t), feed: readOf(t, reply) });

/** The whole deck, every reply read, questions loaded. */
function full(): State {
  const state = live([ask, allow, broke, oauth, longTitle, seen, billing, docs]);
  return msgs(
    state,
    { type: "t3.question", requestId: ask.pendingRuntimeRequest!.id, questions: [migration] },
    readMsg(oauth, OAUTH_REPLY),
    readMsg(longTitle, "HUD: Exports write to the new schema.\nMarch is backfilled, 41k rows.\nOld tables kept for a week."),
    readMsg(seen, "HUD: Node 24 everywhere.\nCI is green."),
    readMsg(broke, "The scheduler split compiles, but three tests fail on the timezone fixtures."),
    readMsg(allow, "I need to run the migration against the dev database."),
    { type: "t3.thread", feed: ticker },
  );
}

/** Now with the card of thread `id` on screen, or the base card for null. */
function onCard(state: State, id: string | null): State {
  const cards = deck(state);
  const index = id === null ? cards.length : cards.findIndex((t) => t.id === id);
  return replace(state, { kind: "home", at: { threadId: id, index } });
}

const over = (state: State, ...screens: Screen[]) => screens.reduce(push, state);

function voice(state: State, to: Destination, phase: TakePhase): State {
  return { ...push(state, { kind: "voice", take: 1 }), takes: 1, voice: { id: 1, to, hints: [], phase } };
}

const toBilling: Destination = { kind: "thread", threadId: billing.id };
const SPOKEN = "also add a test for the zero tax case and run the whole billing suite before you stop";

const ROWS: SheetState[] = [
  { name: "now-question", label: "Now: question card", state: () => onCard(full(), ask.id) },
  { name: "now-approval", label: "Now: approval card", state: () => onCard(full(), allow.id) },
  { name: "now-failed", label: "Now: failed card", state: () => onCard(full(), broke.id) },
  { name: "now-finished", label: "Now: finished, PR facts", state: () => onCard(full(), oauth.id) },
  { name: "now-long-title", label: "Now: long title", state: () => onCard(full(), longTitle.id) },
  { name: "now-seen", label: "Now: seen card", state: () => onCard(full(), seen.id) },
  { name: "now-loading", label: "Now: reply loading", state: () => onCard(live([oauth]), oauth.id) },
  { name: "now-offline", label: "Now: offline", state: () => msgs(onCard(full(), oauth.id), { type: "t3.connection", status: "offline" }) },
  { name: "now-end", label: "Now: end of the deck", state: () => onCard(full(), null) },
  { name: "now-clear", label: "Now: all clear", state: () => live([billing, docs]) },
  { name: "now-clear-idle", label: "Now: all clear, idle", state: () => live([]) },
  { name: "now-connecting", label: "Now: connecting", state: () => update(initialState(), { type: "clock", now: T0 }).state },
  {
    name: "card-menu",
    label: "Card menu, suggestion",
    state: () =>
      over(msgs(full(), { type: "t3.suggestion", threadId: oauth.id, suggestion: { runId: "run-oauth", text: "commit this" } }), { kind: "card", threadId: oauth.id }),
  },
  { name: "card-menu-moved", label: "Card menu, two rows down", state: () => ({ ...over(full(), { kind: "card", threadId: oauth.id }), cursor: 2 }) },
  { name: "card-menu-question", label: "Card menu, question", state: () => over(full(), { kind: "card", threadId: ask.id }) },
  { name: "snooze", label: "Snooze", state: () => over(full(), { kind: "card", threadId: oauth.id }, { kind: "snooze", threadId: oauth.id }) },
  { name: "base-menu", label: "Base card menu", state: () => over(onCard(full(), null), { kind: "base" }) },
  { name: "working", label: "Working", state: () => over(msgs(full(), { type: "clock", now: T0 + 2 * MIN }), { kind: "base" }, { kind: "working" }) },
  { name: "working-none", label: "Working, none", state: () => over(live([]), { kind: "base" }, { kind: "working" }) },
  { name: "thread-ticker", label: "Thread: working", state: () => over(full(), { kind: "working" }, { kind: "thread", threadId: billing.id }) },
  {
    name: "thread-streaming",
    label: "Thread: reply streaming",
    state: () =>
      over(
        msgs(full(), {
          type: "t3.thread",
          feed: { ...ticker, reply: { messageId: "m", text: "Done. Rounding now happens once, at the end of the invoice, half to even", streaming: true, createdAt: iso(T0) } },
        }),
        { kind: "thread", threadId: billing.id },
      ),
  },
  {
    name: "thread-reply",
    label: "Thread: reply, page 1",
    state: () => over(msgs(full(), { type: "t3.thread", feed: readOf(seen, LONG_REPLY) }), { kind: "thread", threadId: seen.id }),
  },
  {
    name: "thread-reply-2",
    label: "Thread: reply, page 2",
    state: () =>
      over(msgs(full(), { type: "t3.thread", feed: readOf(seen, LONG_REPLY) }), { kind: "thread", threadId: seen.id, spot: { kind: "latest", replyId: "m-seen", page: 1 } }),
  },
  { name: "thread-older", label: "Thread: older reply, its age", state: () => reading({ kind: "entry", id: "s2", page: 0 }) },
  { name: "thread-older-2", label: "Thread: older reply, page 2", state: () => reading({ kind: "entry", id: "s2", page: 1 }) },
  { name: "thread-you", label: "Thread: your message", state: () => reading({ kind: "entry", id: "s1", page: 0 }) },
  { name: "thread-sent", label: "Thread: sent by an agent", state: () => reading({ kind: "entry", id: "s3", page: 0 }) },
  { name: "thread-loading", label: "Thread: loading earlier", state: () => reading({ kind: "edge", before: "s1" }) },
  { name: "thread-read-failed", label: "Thread: earlier failed", state: () => reading({ kind: "edge", before: "s1" }, { type: "t3.history", threadId: seen.id, cursor: "c1", page: null }) },
  { name: "thread-start", label: "Thread: start of thread", state: () => reading({ kind: "edge", before: "s1" }, { type: "t3.history", threadId: seen.id, cursor: "c1", page: { said: [], older: null } }) },
  {
    name: "actions-latest",
    label: "Actions, on an older entry",
    state: () => over(reading({ kind: "entry", id: "s4", page: 0 }), { kind: "actions", threadId: seen.id }),
  },
  {
    name: "thread-ticker-back",
    label: "Thread: behind the ticker",
    state: () =>
      over(
        msgs(full(), { type: "t3.thread", feed: { ...ticker, activeRunId: "r-b2", conversation: [said("b1", "agent", "Tax rounding is per line today. I will move it to the invoice total.", 0.5), said("b2", "you", "Go ahead, and keep the CSV export as it is.", 0.2)] } }),
        { kind: "thread", threadId: billing.id, spot: { kind: "entry", id: "b2", page: 0 } },
      ),
  },
  { name: "thread-failed", label: "Thread: failed", state: () => over(full(), { kind: "thread", threadId: broke.id }) },
  { name: "thread-approval", label: "Thread: waits for OK", state: () => over(full(), { kind: "thread", threadId: allow.id }) },
  { name: "thread-t3po", label: "Thread: T-3PO", state: () => over(live([t3po]), { kind: "thread", threadId: t3po.id }) },
  {
    name: "question",
    label: "Question",
    state: () => over(full(), { kind: "question", threadId: ask.id, requestId: ask.pendingRuntimeRequest!.id, picked: [], full: false }),
  },
  {
    name: "question-long",
    label: "Question, cut",
    state: () =>
      over(msgs(full(), { type: "t3.question", requestId: ask.pendingRuntimeRequest!.id, questions: [longQuestion] }), {
        kind: "question", threadId: ask.id, requestId: ask.pendingRuntimeRequest!.id, picked: [], full: false,
      }),
  },
  {
    name: "question-all",
    label: "Question, show all",
    state: () => over(full(), { kind: "question", threadId: ask.id, requestId: ask.pendingRuntimeRequest!.id, picked: [], full: true }),
  },
  { name: "approve", label: "Approval", state: () => over(full(), { kind: "approve", threadId: allow.id, requestId: allow.pendingRuntimeRequest!.id }) },
  { name: "actions", label: "Actions, working", state: () => over(full(), { kind: "thread", threadId: billing.id }, { kind: "actions", threadId: billing.id }) },
  { name: "actions-idle", label: "Actions, stopped", state: () => over(full(), { kind: "thread", threadId: seen.id }, { kind: "actions", threadId: seen.id }) },
  {
    name: "quick",
    label: "Quick reply, suggestion",
    state: () =>
      over(msgs(full(), { type: "t3.suggestion", threadId: oauth.id, suggestion: { runId: "run-oauth", text: "commit this and open a PR" } }), { kind: "thread", threadId: oauth.id }, { kind: "quick", threadId: oauth.id }),
  },
  { name: "voice-listening", label: "Voice: listening", state: () => voice(full(), toBilling, { kind: "listening", words: "" }) },
  { name: "voice-words", label: "Voice: words", state: () => voice(full(), toBilling, { kind: "listening", words: SPOKEN }) },
  { name: "voice-ending", label: "Voice: ending", state: () => voice(full(), toBilling, { kind: "ending", words: SPOKEN }) },
  { name: "voice-heard", label: "Voice: confirm, steer", state: () => voice(full(), toBilling, { kind: "heard", text: "Also add a test for the zero tax case and run the whole billing suite before you stop.", sendsIn: null }) },
  { name: "voice-countdown", label: "Voice: sends in 2", state: () => voice(full(), { kind: "thread", threadId: seen.id }, { kind: "heard", text: "Bump the lockfile too.", sendsIn: 2 }) },
  { name: "voice-t3po", label: "Voice: to T-3PO", state: () => voice(full(), { kind: "t3po" }, { kind: "heard", text: "Start a thread in web to add dark mode to the settings page.", sendsIn: null }) },
  {
    name: "voice-answer",
    label: "Voice: answer",
    state: () => voice(full(), { kind: "answer", threadId: ask.id, requestId: ask.pendingRuntimeRequest!.id, questionId: "q1" }, { kind: "heard", text: "Squash them, but keep the down migration.", sendsIn: null }),
  },
  { name: "voice-empty", label: "Voice: heard nothing", state: () => voice(full(), toBilling, { kind: "empty" }) },
  { name: "voice-no-ear", label: "Voice: no ear", state: () => voice(full(), toBilling, { kind: "failed", problem: "no-ear" }) },
  { name: "voice-unreachable", label: "Voice: ear unreachable", state: () => voice(full(), toBilling, { kind: "failed", problem: "unreachable" }) },
  { name: "rest-dark", label: "Rest: all clear", state: () => ({ ...live([]), rest: { kind: "resting", id: 1 } }) },
  { name: "rest-count", label: "Rest: count", state: () => ({ ...full(), rest: { kind: "resting", id: 1 } }) },
  { name: "rest-peek", label: "Rest: peek", state: () => ({ ...full(), rest: { kind: "peek", id: 1, threadIds: [oauth.id] } }) },
  { name: "notice-sent", label: "Notice: Sent", state: () => msgs(onCard(full(), oauth.id), { type: "notice", text: "Sent" }) },
  {
    name: "pair",
    label: "Not paired",
    state: () => ({ ...live([]), nav: [{ kind: "pair", why: { kind: "unpaired" } }] }),
  },
  { name: "pair-pocket", label: "Not paired, pocket", state: () => ({ ...live([]), surface: "pocket", nav: [{ kind: "pair", why: { kind: "unpaired" } }] }) },
  { name: "now-g2", label: "Now: G2 defaults", profile: G2, state: () => onCard(full(), oauth.id) },
  { name: "check-intro", label: "First-day check", state: () => checking(full()) },
  { name: "check-hold", label: "Check: hold", state: () => checking(full(), TAP) },
  { name: "check-rebuild", label: "Check: timing rebuilds", state: () => checking(full(), TAP, { type: "hold.start" }, { type: "hold.end" }, { type: "painted", call: "rebuild", ms: 40 }) },
  { name: "check-update", label: "Check: timing updates", state: () => checking(full(), TAP, TAP, { type: "check.due", step: "rebuild" }, { type: "painted", call: "upgrade", ms: 40 }) },
  { name: "check-glyphs", label: "Check: glyphs", state: () => checking(full(), TAP, TAP, { type: "check.due", step: "rebuild" }, { type: "check.due", step: "update" }) },
  { name: "check-swipe", label: "Check: short swipes", state: () => msgs(toSwipe(), ...swiped([1, 1])) },
  { name: "check-swipe-long", label: "Check: long swipes", state: () => msgs(toSwipe(), ...swiped([1, 1, 1, 3])) },
  {
    name: "check-done",
    label: "Check: done",
    state: () => msgs(toSwipe(), ...swiped([1, 1, 1, 3, 2, 3]), { type: "check.due", step: "swipe" }, { type: "check.heard", frames: 597 }, { type: "check.due", step: "mic" }),
  },
];

/** The first-day check at its swipe step, every step before it answered yes. */
function toSwipe(): State {
  const glyphs = checking(full(), TAP, { type: "hold.start" }, { type: "hold.end" }, { type: "check.due", step: "rebuild" }, { type: "check.due", step: "update" });
  const yes = (state: State): Msg => ({ type: "tap", target: { kind: "check", step: (top(state) as { step: CheckStep }).step, answer: true } });
  const levels = msgs(glyphs, yes(glyphs));
  return msgs(levels, yes(levels));
}

/** Swipes towards the next line, 2 s apart, each sending `events` scroll events 80 ms apart. */
const swiped = (events: number[]): Msg[] =>
  events.flatMap((n, i) => Array.from({ length: n }, (_, k): Msg => ({ type: "scroll", edge: "bottom", at: i * 2000 + k * 80 })));

/** Every row on pocket's profile, except a row that names its own. */
export const SHEET: SheetState[] = ROWS.map((row) => ({ ...row, state: () => ({ ...row.state(), profile: row.profile ?? POCKET }) }));

/** The first-day check, started from the phone, after `then`. */
function checking(state: State, ...then: Msg[]): State {
  return msgs(state, { type: "check.start" }, ...then);
}

const TAP: Msg = { type: "tap", target: null };
