import { describe, expect, test } from "bun:test";
import { view } from "../loop.ts";
import { grid, layout, patch } from "../page.ts";

const BODY = grid(G2).body;
import { wrap } from "../text.ts";
import { initialState, top, type Msg, type State } from "../state.ts";
import type { Question, ThreadShell } from "../../t3/types.ts";
import { G2 } from "../../surface/profile.ts";
import {
  MIN, T0, approving, asking, changed, clock, failed, finished, iso, labels, live, readOf, run, snapshot, tapLabel, textOf, thread, working,
} from "./fixtures.ts";

const next: Msg = { type: "scroll", edge: "bottom" };
const back: Msg = { type: "scroll", edge: "top" };
const tap: Msg = { type: "tap", target: null };
const double: Msg = { type: "double" };

/** The strip up to its first gap: the position on Now (`1/4`), or the whole strip elsewhere. */
const strip = (s: State) => view(s).strip?.text.split("  ")[0];
/** The body's lines as read: centring and blank lines dropped. */
const plain = (s: State) => textOf(view(s)).split("\n").map((l) => l.trim()).filter(Boolean).join("\n");
const firstLine = (s: State) => plain(s).split("\n")[0]!;
/** The first line of every card from the one on screen to the base card. */
function walk(state: State): string[] {
  const out = [firstLine(state)];
  // A card's strip leads with its place (`2/3`); the base card's does not, and the deck goes round after it.
  for (let s = state; /^\d+\//.test(strip(s) ?? ""); ) out.push(firstLine((s = run(s, next).state)));
  return out;
}
const titles = (state: State) => walk(state).map((l) => l.replace(/\s{2,}\S+$/, ""));
const tapRow = (state: State, label: string) => tapLabel(state, label, view);
const read = (t: ThreadShell, reply: string): Msg => ({ type: "t3.read", threadId: t.id, stop: t.updatedAt, feed: readOf(t, reply) });

describe("Now: the deck", () => {
  test("questions, approvals, failed, finished unseen, then finished and seen, each newest first; never working", () => {
    const state = live([
      thread("seen-old", { status: "completed" }),
      working("work", 1),
      finished("done"),
      failed("broke"),
      asking("ask"),
      approving("allow"),
      thread("seen-new", { status: "completed" }),
      finished("done-new"),
    ]);
    expect(titles(state)).toEqual([
      "? web: ask", "! web: allow", "x web: broke", "+ web: done-new", "+ web: done", "web: seen-new", "web: seen-old", "End of the deck",
    ]);
  });

  test("leaves out settled, snoozed, archived and child threads", () => {
    const state = live([
      finished("ok"),
      finished("settled", { settledOverride: "settled" }),
      finished("snoozed", { snoozedUntil: iso(T0 + 60 * MIN), snoozedAt: iso(T0 - MIN) }),
      finished("child", { parentThreadId: "ok" }),
      finished("archived", { archivedAt: iso(T0) }),
    ]);
    expect(titles(state)).toEqual(["+ web: ok", "End of the deck"]);
  });

  test("a snoozed card comes back when its time is up, or sooner for a new question or a failure, but not for a finish", () => {
    const snooze = { snoozedUntil: iso(T0 + 60 * MIN), snoozedAt: iso(T0 - MIN) };
    const state = live([finished("s", snooze)]);
    expect(strip(state)).toBe("Now");
    expect(strip(run(state, clock(T0 + 61 * MIN)).state)).toBe("1/1");
    expect(strip(run(state, changed(finished("s", { ...snooze, latestRunCompletedAt: iso(T0) }))).state)).toBe("Now");
    expect(strip(run(state, changed(failed("s", { ...snooze, latestRunCompletedAt: iso(T0) }))).state)).toBe("1/1");
    const question = (at: number) => ({ id: "q", kind: "user_input" as const, blocking: true, createdAt: iso(at) });
    expect(strip(run(state, changed(asking("s", { ...snooze, pendingRuntimeRequest: question(T0) }))).state)).toBe("1/1");
    expect(strip(run(state, changed(asking("s", { ...snooze, pendingRuntimeRequest: question(T0 - 2 * MIN) }))).state)).toBe("Now");
  });
});

describe("Now: a card", () => {
  test("every card reads its thread once, an approval and a question too, though their runs count as busy", () => {
    for (const t of [approving("allow"), asking("ask"), failed("x")]) {
      expect(run(initialState(), { type: "t3.connection", status: "live" }, { type: "t3.shell", items: [snapshot(10, [t])] }).effects).toContainEqual({ type: "t3.read", threadId: t.id, stop: t.pendingRuntimeRequest?.createdAt ?? t.updatedAt });
    }
  });

  test("the glyph, project and title, how long ago it stopped, then the reply's HUD lines alone", () => {
    const t = finished("fix oauth redirect", { projectId: "api", updatedAt: iso(T0 - 12 * MIN) });
    const reply = "I traced it to the callback.\n\n**HUD:**\n- Redirect loop fixed\n- 12 auth tests pass\n- a\n- b\n- fifth line";
    const state = run(live([t]), read(t, reply)).state;
    const [head, gap, ...body] = textOf(view(state)).split("\n");
    expect(head).toBe("+ api: fix oauth redirect");
    expect(view(state).strip?.text).toBe("1/1  done 12m ago");
    expect(gap).toBe("");
    expect(body).toEqual(["Redirect loop fixed", "12 auth tests pass", "a", "b"]);
  });

  test("T-3PO reads as T-3PO, without the No project it lives in", () => {
    const t3po = finished("t", { projectId: "scratch", title: "T-3PO", tags: ["T-3PO"] });
    const state = run(live([t3po]), { type: "t3.shell", items: [{ kind: "project.updated", sequence: 999, project: { id: "scratch", title: "No project" } }] }).state;
    expect(firstLine(state)).toBe("+ T-3PO");
    expect(strip(run(state, tap).state)).toBe("T-3PO");
  });

  test("its menu names the thread as the card does, with the project cut short", () => {
    const state = live([finished("a", { projectId: "remnant", title: "fix the oauth redirect loop in the callback" })]);
    expect(firstLine(state)).toMatch(/^\+ remnant: fix the oauth/);
    expect(strip(run(state, tap).state)).toBe("remnant: fix the oauth redirect loop in the callback");
  });

  test("a reply with no HUD block shows from its top, as before", () => {
    const t = finished("a");
    const state = run(live([t]), read(t, "## Done\nAll **green**.")).state;
    expect(textOf(view(state)).split("\n").slice(2)).toEqual(["Done", "All green."]);
  });

  test("shows loading until its read lands, and a failure leads with its error", () => {
    const t = failed("bump node", { lastError: "pnpm install failed" });
    const state = live([t]);
    expect(textOf(view(state))).toEndWith("Failed: pnpm install failed\n\nLoading...");
    expect(textOf(view(run(state, read(t, "I could not install.")).state))).toEndWith("Failed: pnpm install failed\n\nI could not install.");
  });

  test("a question card shows the question and its options", () => {
    const t = asking("a");
    const q: Question = {
      id: "x", header: "", question: "Squash the migrations?", multiSelect: false, allowCustomAnswer: true,
      options: [{ label: "Squash", value: "Squash", description: "" }, { label: "Keep", value: "Keep", description: "" }],
    };
    const state = run(live([t]), { type: "t3.question", requestId: "q-a", questions: [q] }).state;
    expect(textOf(view(state)).split("\n").slice(2)).toEqual(["Squash the migrations?", "- Squash", "- Keep"]);
  });

  test("an answered question keeps its text until its card leaves, by a tap or in words, never Loading", () => {
    const t = asking("a");
    const q: Question = {
      id: "x", header: "", question: "Squash the migrations?", multiSelect: false, allowCustomAnswer: true,
      options: [{ label: "Squash", value: "Squash", description: "" }, { label: "Keep", value: "Keep", description: "" }],
    };
    const card = run(live([t, finished("b")]), { type: "t3.question", requestId: "q-a", questions: [q] }).state;
    const question = run(tapLabel(run(card, tap).state, "Answer", view).state).state;
    const tapped = tapLabel(question, "Squash", view);
    expect(tapped.effects).toContainEqual(expect.objectContaining({ type: "t3.answer", requestId: "q-a" }));
    expect(top(tapped.state).kind).toBe("home");
    expect(textOf(view(tapped.state))).toContain("Squash the migrations?");
    expect(textOf(view(tapped.state))).not.toContain("Loading");
    const said = run(card, { type: "hold.start" }, { type: "voice.final", take: 1, text: "squash them", autoSend: false }, tap).state;
    expect(top(said).kind).toBe("home");
    expect(textOf(view(said))).toContain("Squash the migrations?");
    const gone = run(tapped.state, changed({ ...t, status: "running", pendingRuntimeRequest: null })).state;
    expect(firstLine(gone)).toBe("+ web: b");
  });

  test("reads the next card ahead, one card only, so a swipe shows its reply, not Loading", () => {
    const [a, b, c] = [finished("a"), finished("b"), finished("c")];
    const reads = (state: State) => [...state.issued.values()].flatMap((e) => (e.type === "t3.read" ? [e.threadId] : []));
    const state = live([a, b, c]);
    const [first, second] = titles(state);
    expect(reads(state)).toEqual([first!.replace("+ web: ", ""), second!.replace("+ web: ", "")]);
    const landed = run(state, ...[a, b, c].map((t) => read(t, `reply of ${t.id}`))).state;
    expect(textOf(view(run(landed, next).state))).not.toContain("Loading");
    expect(reads(run(landed, next).state)).toEqual([]);
  });

  test("a title too long for its line wraps onto a second, and the outcome gives up a line", () => {
    const t = finished("long", { projectId: "remnant", title: "fix the oauth redirect loop in the callback handler and add a regression test" });
    const hud = "HUD:\nRedirect loop fixed.\nThe callback kept the old state param.\n12 auth tests pass.\nReady for review.";
    const lines = textOf(view(run(live([t]), read(t, hud)).state)).split("\n");
    expect(lines[0]).toBe("+ remnant: fix the oauth redirect loop in the callback handler");
    expect(lines[1]).toBe("and add a regression test");
    expect(lines.slice(2)).toEqual(["", "Redirect loop fixed.", "The callback kept the old state param.", "12 auth tests pass.", "Ready for review."]);
    expect(lines.every((l) => wrap(l, BODY.width).length === 1)).toBe(true);
    const longer = finished("long", { title: `${t.title} on both the web and the mobile clients, then ship it` });
    expect(textOf(view(run(live([longer]), read(longer, hud)).state)).split("\n")[1]).toEndWith("...");
  });

  test("a reply under a two-line title is cut to what fits", () => {
    const t = finished("long", { title: "fix the oauth redirect loop in the callback handler and add a regression test" });
    const state = run(live([t]), read(t, Array.from({ length: 30 }, (_, i) => `line ${i}`).join("\n"))).state;
    const lines = textOf(view(state)).split("\n");
    expect(lines).toHaveLength(9);
    expect(lines.at(-1)).toBe("line 5");
  });

  test("a long reply is cut to what fits under the title", () => {
    const t = finished("long");
    const state = run(live([t]), read(t, Array.from({ length: 30 }, (_, i) => `line ${i}`).join("\n"))).state;
    const lines = textOf(view(state)).split("\n");
    expect(lines).toHaveLength(9);
    expect(lines.at(-1)).toBe("line 6");
  });

  test("reads the reply of the card on screen and the next once per stop, and again after it stops anew", () => {
    const [a, b] = [finished("a"), finished("b")];
    const boot = live([a, b]);
    const want = (t: ThreadShell) => ({ type: "t3.read" as const, threadId: t.id, stop: t.updatedAt });
    expect([...boot.issued.values()].filter((e) => e.type === "t3.read")).toEqual([want(b), want(a)]);
    const loaded = run(boot, read(b, "done"), read(a, "done too"));
    expect(loaded.effects).toContainEqual({ type: "cancel", effect: want(b) });
    expect(run(loaded.state, next, back).effects.filter((e) => e.type === "t3.read")).toEqual([]);
    const again = finished("b", { updatedAt: iso(T0) });
    expect(run(loaded.state, changed(again)).effects).toContainEqual(want(again));
  });
});

describe("Now: the strip", () => {
  test("the position and the count, what the card did and when, then the connection only when it is not live", () => {
    const state = live([finished("a"), asking("b", { updatedAt: iso(T0 - 2 * MIN) }), finished("c"), working("w", 3)]);
    expect(view(state).strip).toEqual({ text: "1/3  asked 2m ago", aside: "" });
    expect(view(run(state, next, next).state).strip?.text).toMatch(/^3\/3  done \d+m ago$/);
    expect(view(run(state, next, next, next).state).strip?.text).toBe("3 waiting");
    expect(view(run(state, { type: "t3.connection", status: "offline" }).state).strip?.aside).toBe("offline");
  });
});

describe("Now: swiping", () => {
  test("down for the next card, up for the previous, and the deck goes round: on from the base card is the first card, back from the first card is the base card", () => {
    const state = live([finished("a"), finished("b")]);
    expect(titles(state)).toEqual(["+ web: b", "+ web: a", "End of the deck"]);
    const end = run(state, next, next).state;
    expect(firstLine(end)).toBe("End of the deck");
    expect(firstLine(run(end, back).state)).toMatch(/^\+ web: a/);
    const round = run(end, next).state;
    expect(firstLine(round)).toBe(firstLine(state));
    expect(strip(round)).toBe("1/2");
    expect(firstLine(run(state, back).state)).toBe("End of the deck");
    expect(firstLine(run(state, back, back).state)).toMatch(/^\+ web: a/);
    expect(firstLine(run(state, next, next, next, next).state)).toMatch(/^\+ web: a/);
  });

  test("a deck of one goes round too, and an empty deck has nowhere to go", () => {
    const one = live([finished("a")]);
    expect(firstLine(run(one, next).state)).toBe("End of the deck");
    expect(firstLine(run(one, next, next).state)).toMatch(/^\+ web: a/);
    expect(firstLine(run(one, back).state)).toBe("End of the deck");
    const none = live([]);
    expect(firstLine(run(none, next).state)).toBe("All clear");
    expect(firstLine(run(none, back).state)).toBe("All clear");
  });

  test("on the base card the first card's reply is read, so the swipe round lands on a reply", () => {
    const end = run(live([finished("a"), finished("b")]), next, next).state;
    const reads = [...end.issued.values()].filter((e) => e.type === "t3.read").map((e) => e.type === "t3.read" && e.threadId);
    expect(reads).toContain("b");
  });

  test("a swipe and a new card are text updates in place, never a rebuild", () => {
    const state = live([finished("a"), finished("b")]);
    const glasses = (s: State) => layout(view(s), G2);
    expect(patch(glasses(state), glasses(run(state, next).state)).kind).toBe("upgrade");
    expect(patch(glasses(state), glasses(run(state, next, next).state)).kind).toBe("upgrade");
    expect(patch(glasses(state), glasses(run(state, changed(asking("c"))).state)).kind).toBe("upgrade");
  });
});

describe("Now: the card on screen stays", () => {
  test("when another thread stops, the count changes and the new card takes its place in the order", () => {
    const state = run(live([finished("a"), finished("b")]), next).state;
    expect(strip(state)).toBe("2/2");
    const asked = run(state, changed(asking("c"))).state;
    expect(firstLine(asked)).toBe(firstLine(state));
    expect(strip(asked)).toBe("3/3");
    expect(titles(run(asked, back, back).state)[0]).toBe("? web: c");
  });

  test("the first card holds too, once the shell is in", () => {
    const state = live([finished("a")]);
    const asked = run(state, changed(asking("b"))).state;
    expect(firstLine(asked)).toMatch(/^\+ web: a/);
    expect(strip(asked)).toBe("2/2");
  });

  test("a card whose thread starts working or is settled elsewhere gives its place to the card after it", () => {
    const state = run(live([finished("a"), finished("b"), finished("c")]), next).state;
    expect(firstLine(state)).toMatch(/^\+ web: b/);
    const working = run(state, changed(thread("b", { status: "running" }))).state;
    expect(firstLine(working)).toMatch(/^\+ web: a/);
    expect(strip(working)).toBe("2/2");
    const settled = run(state, changed(finished("b", { settledOverride: "settled" }))).state;
    expect(firstLine(settled)).toMatch(/^\+ web: a/);
    const last = run(settled, changed(finished("a", { settledOverride: "settled" }))).state;
    expect(firstLine(last)).toBe("End of the deck");
  });

  test("All clear gives way to the first card that arrives", () => {
    const state = live([working("w", 1)]);
    expect(plain(state)).toBe("All clear\n1 agent working");
    expect(firstLine(run(state, changed(finished("w"))).state)).toMatch(/^\+ web: w/);
  });

  test("before the shell arrives it says it is connecting, an empty shell is All clear, then the first card shows", () => {
    expect(plain(initialState())).toBe("Connecting to T3");
    expect(plain(run(initialState(), { type: "t3.connection", status: "offline" }).state)).toBe("Can't reach T3");
    const boot = run(live([]), { type: "t3.shell", items: [] }).state;
    expect(plain(boot)).toBe("All clear\nNo agents working");
    expect(strip(live([finished("a"), finished("b")]))).toBe("1/2");
  });
});

describe("Now: a card's menu", () => {
  test("Answer for a question, Open otherwise, then Talk, Snooze and Settle; no Snooze while an approval waits", () => {
    expect(labels(view(run(live([asking("a")]), tap).state))).toEqual(["Answer", "Talk", "Snooze", "Settle"]);
    expect(labels(view(run(live([finished("a")]), tap).state))).toEqual(["Open", "Talk", "Snooze", "Settle"]);
    expect(labels(view(run(live([approving("a")]), tap).state))).toEqual(["Open", "Talk", "Settle"]);
  });

  test("the menu is for the card on screen, and double tap goes back to it", () => {
    const state = run(live([finished("a"), finished("b")]), next).state;
    const menu = run(state, tap).state;
    expect(top(menu)).toEqual({ kind: "card", threadId: "a" });
    expect(firstLine(run(menu, double).state)).toBe(firstLine(state));
  });

  test("Answer opens the question, Open the thread, and opening marks it visited", () => {
    const answered = tapRow(run(live([asking("a")]), tap).state, "Answer");
    expect(top(answered.state)).toEqual({ kind: "question", threadId: "a", requestId: "q-a", picked: [], full: false });
    const t = finished("b");
    const opened = tapRow(run(live([t]), tap).state, "Open");
    expect(opened.state.nav.map((s) => s.kind)).toEqual(["home", "thread"]);
    expect(opened.effects).toContainEqual({ type: "t3.visit", threadId: "b", at: t.updatedAt });
  });

  test("an opened card stays in the deck without its +, starting at the margin", () => {
    const t = finished("a");
    const seen = run(tapRow(run(live([t]), tap).state, "Open").state, changed({ ...t, unseen: null }), double).state;
    expect(firstLine(seen)).toMatch(/^web: a/);
    expect(strip(seen)).toBe("1/1");
  });

  test("Talk hands the thread to voice", () => {
    expect(tapRow(run(live([finished("a")]), tap).state, "Talk").state.voice?.to).toEqual({ kind: "thread", threadId: "a" });
  });

  test("Talk and hold on a question card's menu answer the question, as a hold on the card does", () => {
    const questions: Question[] = [{ id: "color", header: "", question: "Which color?", options: [], multiSelect: false, allowCustomAnswer: true }];
    const menu = run(live([asking("a")]), { type: "t3.question", requestId: "q-a", questions }, tap).state;
    const answer = { kind: "answer" as const, threadId: "a", requestId: "q-a", questionId: "color" };
    expect(tapRow(menu, "Talk").state.voice?.to).toEqual(answer);
    expect(run(menu, { type: "hold.start" }).state.voice?.to).toEqual(answer);
    expect(run(run(menu, { type: "tap", target: { kind: "card", threadId: "a", action: "snooze" } }).state, { type: "hold.start" }).state.voice?.to).toEqual(answer);
  });

  test("closes once its card leaves the deck, so words sent from it land on the next card", () => {
    const other = finished("b");
    const t = finished("a");
    const menu = run(live([other, t]), tap).state;
    const sent = run(tapRow(menu, "Talk").state, { type: "voice.final", take: 1, text: "commit it", autoSend: false }, tap).state;
    expect(top(sent).kind).toBe("card");
    const working = run(sent, changed({ ...t, status: "running", unseen: null })).state;
    expect(top(working).kind).toBe("home");
    expect(firstLine(working)).toMatch(/^\+ web: b/);
  });
});

describe("Now: settle and snooze", () => {
  const deck = () => run(live([finished("a"), finished("b"), finished("c")]), next).state;

  test("Settle settles the thread, says so, and shows the next card at once", () => {
    const out = tapRow(run(deck(), tap).state, "Settle");
    expect(out.effects).toContainEqual({ type: "t3.settle", threadId: "b" });
    expect(out.state.nav.map((s) => s.kind)).toEqual(["home"]);
    expect(view(out.state).strip).toMatchObject({ aside: "Settled" });
    expect(firstLine(out.state)).toMatch(/^\+ web: a/);
    expect(strip(run(out.state, changed(finished("b", { settledOverride: "settled" }))).state)).toBe("2/2");
  });

  test("a settle that fails brings the card back", () => {
    const out = tapRow(run(deck(), tap).state, "Settle").state;
    expect(strip(run(out, { type: "away.undo", threadId: "b" }).state)).toBe("2/3");
  });

  test("Snooze offers 1 hour, 3 hours and Tomorrow, snoozes with T3, and shows the next card", () => {
    const choices = tapRow(run(deck(), tap).state, "Snooze").state;
    expect(labels(view(choices))).toEqual(["1 hour", "3 hours", "Tomorrow"]);
    const out = tapRow(choices, "1 hour");
    expect(out.effects).toContainEqual({ type: "t3.snooze", threadId: "b", until: iso(T0 + 60 * MIN) });
    expect(view(out.state).strip).toMatchObject({ aside: "Snoozed" });
    expect(firstLine(out.state)).toMatch(/^\+ web: a/);
    const three = tapRow(choices, "3 hours").effects.find((e) => e.type === "t3.snooze");
    expect(three).toMatchObject({ until: iso(T0 + 180 * MIN) });
  });

  test("Tomorrow is nine in the morning of the next day, local time", () => {
    const out = tapRow(tapRow(run(deck(), tap).state, "Snooze").state, "Tomorrow");
    const until = new Date((out.effects.find((e) => e.type === "t3.snooze") as { until: string }).until);
    const today = new Date(T0);
    expect([until.getHours(), until.getMinutes()]).toEqual([9, 0]);
    expect(Math.round((until.getTime() - new Date(today.getFullYear(), today.getMonth(), today.getDate(), 9).getTime()) / (24 * 60 * MIN))).toBe(1);
  });

  test("settling the last card leaves All clear", () => {
    const out = tapRow(run(live([finished("a"), working("w", 2)]), tap).state, "Settle").state;
    expect(plain(out)).toBe("All clear\n1 agent working");
    expect(strip(out)).toBe("Now");
  });
});

describe("Now: the base card", () => {
  test("after the last card, how many agents are working", () => {
    const end = run(live([finished("a"), working("w1", 1), working("w2", 2)]), next).state;
    expect(plain(end)).toBe("End of the deck\n2 agents working");
  });

  test("its menu talks to T-3PO or lists the working threads, and a tap opens one live", () => {
    const menu = run(live([working("w1", 1), working("w2", 7)]), tap).state;
    expect(labels(view(menu))).toEqual(["Talk to T-3PO", "Working"]);
    expect(tapRow(menu, "Talk to T-3PO").state.voice?.to).toEqual({ kind: "t3po" });
    const list = tapRow(menu, "Working").state;
    expect(labels(view(list))).toEqual(["web: w1", "web: w2  5m"]);
    const opened = tapRow(list, "web: w1").state;
    expect(top(opened)).toEqual({ kind: "thread", threadId: "w1" });
    expect(opened.issued.has(JSON.stringify({ type: "t3.subscribeThread", threadId: "w1" }))).toBe(true);
  });

  test("double tap on Now exits", () => {
    expect(run(live([finished("a")]), double).effects).toEqual([{ type: "app.exit" }]);
  });
});
