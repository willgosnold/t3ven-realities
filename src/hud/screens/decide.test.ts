import { describe, expect, test } from "bun:test";
import { layout, type Item, type Page } from "../page.ts";
import { update, view } from "../loop.ts";
import { initialState, type Effect, type Msg, type State } from "../state.ts";
import type { Question, ShellItem, ThreadShell } from "../../t3/types.ts";
import { openFromNow } from "./fixtures.ts";
import { G2 } from "../../surface/profile.ts";

/** Now, whichever card it holds. */
const HOME = expect.objectContaining({ kind: "home" });

let clock = 0;
const thread = (id: string, over: Partial<ThreadShell> = {}): ThreadShell => ({
  id, projectId: "p1", title: id, status: "idle", pendingRuntimeRequest: null, lastError: null,
  updatedAt: new Date(Date.UTC(2026, 0, 1, 0, 0, clock++)).toISOString(),
  settledAt: null, settledOverride: null, archivedAt: null, parentThreadId: null, ...over,
});
const asking = (id: string, requestId = `req-${id}`) =>
  thread(id, { status: "waiting", pendingRuntimeRequest: { id: requestId, kind: "user_input", blocking: true } });
const question = (id: string, text: string, labels: string[], over: Partial<Question> = {}): Question => ({
  id, header: id, question: text, multiSelect: false, allowCustomAnswer: true,
  options: labels.map((label) => ({ label, value: label, description: `about ${label}` })), ...over,
});
const SQUASH = question("squash", "Squash the two migrations, or keep them separate?", ["Squash", "Keep separate"]);
const snapshot = (threads: ThreadShell[]): Msg => ({
  type: "t3.shell",
  items: [{ kind: "snapshot", snapshotSequence: 10, threads, archivedThreads: [], projects: [{ id: "p1", title: "web" }], enrichment: false }],
});
let seq = 11;
const updated = (t: ThreadShell): Msg => ({ type: "t3.shell", items: [{ kind: "thread.updated", sequence: seq++, location: "active", thread: t } satisfies ShellItem] });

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
const live = (...threads: ThreadShell[]) => run(initialState(), { type: "t3.connection", status: "live" }, snapshot(threads)).state;

const items = (page: Page): Item[] => (page.body.kind === "text" ? [] : page.body.items);
const labels = (state: State) => items(view(state)).map((i) => i.label);
const tapRow = (page: Page, label: string): Msg => ({ type: "tap", target: items(page).find((i) => i.label === label)?.target ?? null });
const tapLabel = (state: State, label: string) => run(state, tapRow(view(state), label));
const loaded = (requestId: string, ...questions: Question[]): Msg => ({ type: "t3.question", requestId, questions });
const of = <T extends Effect["type"]>(effects: Effect[], type: T) => effects.filter((e): e is Extract<Effect, { type: T }> => e.type === type);
const tap: Msg = { type: "tap", target: null };
const double: Msg = { type: "double" };

/** Home, then the card of thread `a`, its question loaded. */
const onCard = (...questions: Question[]) => run(live(asking("a")), open("a"), loaded("req-a", ...(questions.length ? questions : [SQUASH]))).state;

describe("opening a thread", () => {
  test("a thread that is asking opens straight on its question, any other on the Thread", () => {
    const state = live(asking("a"), thread("b"));
    expect(run(state, open("a")).state.nav.at(-1)).toEqual({ kind: "question", threadId: "a", requestId: "req-a", picked: [], full: false });
    expect(run(state, open("b")).state.nav.at(-1)).toEqual({ kind: "thread", threadId: "b" });
  });

  test("opening marks the thread visited in T3 Code, at the shell's updatedAt", () => {
    const b = thread("b", { unseen: "finished" });
    expect(of(run(live(b), open("b")).effects, "t3.visit")).toEqual([{ type: "t3.visit", threadId: "b", at: b.updatedAt }]);
  });

  test("Actions' strip shows the thread's glyph, as every other strip does", () => {
    const actions = (t: ThreadShell) => view(run(live(t), open(t.id), tap).state).strip;
    expect(actions(thread("a", { status: "running" }))).toEqual({ text: "web: a", aside: ">" });
    expect(actions(thread("a", { status: "completed" }))?.aside).toBe("");
  });

  test("a tap on the Thread opens what is pending, or else Actions", () => {
    const tapOnThread = (t: ThreadShell, ...first: Msg[]) => run(live(t), open(t.id), ...first, tap).state.nav.at(-1);
    expect(tapOnThread(thread("a"))).toEqual({ kind: "actions", threadId: "a" });
    expect(tapOnThread(asking("a"), double)).toMatchObject({ kind: "question", requestId: "req-a" });
    expect(tapOnThread(thread("a", { pendingRuntimeRequest: { id: "r", kind: "command", blocking: true } }))).toMatchObject({ kind: "approve" });
  });
});

describe("question card", () => {
  test("reads the question once when it opens, and shows it loading until then", () => {
    const opened = run(live(asking("a")), open("a"));
    expect(of(opened.effects, "t3.fetchQuestion")).toEqual([{ type: "t3.fetchQuestion", threadId: "a", requestId: "req-a" }]);
    expect(view(opened.state).body).toMatchObject({ kind: "menu", detail: "Loading..." });
    expect(run(opened.state, { type: "scroll", edge: "bottom" }).effects).toEqual([]);
  });

  test("shows the question on top and its options below, then Say it", () => {
    const page = view(onCard());
    expect(page.strip).toEqual({ text: "web: a", aside: "?" });
    expect(page.body).toMatchObject({ kind: "menu", detail: SQUASH.question });
    expect(items(page).map((i) => i.label)).toEqual(["Squash", "Keep separate", "Say it"]);
  });

  test("a tap answers with that option and acknowledges at once", () => {
    const out = tapLabel(onCard(), "Keep separate");
    expect(of(out.effects, "t3.answer")).toEqual([{ type: "t3.answer", threadId: "a", requestId: "req-a", answers: { squash: "Keep separate" } }]);
    expect(view(out.state).strip?.aside).toBe("Sent");
  });

  test("the acknowledgement expires, and an older expiry leaves a newer notice alone", () => {
    const out = tapLabel(onCard(), "Squash");
    const [expire] = of(out.effects, "notice.expire");
    const newer = run(out.state, { type: "notice", text: "Answer failed" }).state;
    expect(view(run(newer, { type: "notice.clear", id: expire!.id }).state).strip?.aside).toBe("Answer failed");
    expect(view(run(out.state, { type: "notice.clear", id: expire!.id }).state).strip?.aside).toBe("");
  });

  test("several questions show one at a time and are answered together after the last", () => {
    const pick = question("pick", "Which tests?", ["Unit", "E2E"], { multiSelect: true });
    const state = onCard(SQUASH, pick);
    expect(view(state).strip?.aside).toBe("? 1/2");
    const first = tapLabel(state, "Squash");
    expect(of(first.effects, "t3.answer")).toEqual([]);
    expect(view(first.state).strip?.aside).toBe("? 2/2");
    expect(view(first.state).body).toMatchObject({ detail: "Which tests?" });
    const stale = run(first.state, tapRow(view(state), "Keep separate"));
    expect(of(stale.effects, "t3.answer")).toEqual([]);
    const last = tapLabel(first.state, "E2E");
    expect(of(last.effects, "t3.answer")).toEqual([{ type: "t3.answer", threadId: "a", requestId: "req-a", answers: { squash: "Squash", pick: ["E2E"] } }]);
  });

  test("a question too long to show offers Show all, which shows it whole with each option's description", () => {
    const long = question("long", "Context. ".repeat(40) + "Which way?", ["Left", "Right"]);
    const state = onCard(long);
    expect(labels(state)).toEqual(["Left", "Right", "Show all", "Say it"]);
    const all = tapLabel(state, "Show all").state;
    expect(view(all).body.kind).toBe("text");
    expect(view(all).body).toMatchObject({ text: expect.stringContaining("Which way?\n- Left: about Left\n- Right: about Right") });
    expect(layout(view(all), G2).every((c) => c.kind !== "text" || c.content.length <= 999)).toBe(true);
    expect(labels(run(all, tap).state)).toEqual(labels(state));
    expect(labels(run(all, double).state)).toEqual(labels(state));
  });

  test("Say it listens for the answer, and nothing is answered yet", () => {
    const state = onCard();
    const out = tapLabel(state, "Say it");
    expect(out.state.nav).toEqual([...state.nav, { kind: "voice", take: 1 }]);
    expect(out.state.voice?.to).toEqual({ kind: "answer", threadId: "a", requestId: "req-a", questionId: "squash" });
    expect(of(out.effects, "t3.answer")).toEqual([]);
    expect(items(view(state)).at(-1)?.target).toEqual({ kind: "talk", to: { kind: "answer", threadId: "a", requestId: "req-a", questionId: "squash" } });
  });

  test("double tap leaves the question pending and shows the Thread", () => {
    const fromHome = run(onCard(), double);
    expect(fromHome.state.nav).toEqual([HOME, { kind: "thread", threadId: "a" }]);
    expect(of(fromHome.effects, "t3.answer")).toEqual([]);
    const fromThread = run(fromHome.state, tap, loaded("req-a", SQUASH), double);
    expect(fromThread.state.nav).toEqual([HOME, { kind: "thread", threadId: "a" }]);
  });
});

describe("a stale card is never answered", () => {
  test("a request answered elsewhere falls back, and a tap on the old card sends nothing", () => {
    const state = onCard();
    const shown = view(state);
    const gone = run(state, updated(thread("a", { status: "running" }))).state;
    expect(gone.nav).toEqual([HOME]);
    expect(of(run(gone, tapRow(shown, "Squash")).effects, "t3.answer")).toEqual([]);
  });

  test("a different request replacing it is not answered with the old card's tap", () => {
    const state = onCard();
    const shown = view(state);
    const replaced = run(state, updated(asking("a", "req-new"))).state;
    expect(of(run(replaced, tapRow(shown, "Squash")).effects, "t3.answer")).toEqual([]);
  });

  test("a read that finds the request no longer pending falls back", () => {
    const opened = run(live(asking("a")), open("a")).state;
    expect(run(opened, { type: "t3.question", requestId: "req-a", questions: null }).state.nav).toEqual([HOME]);
  });

  test("a failed answer reads the question again, and the card opens again", () => {
    const answered = tapLabel(onCard(), "Squash").state;
    expect(run(answered, open("a")).state.nav.at(-1)).toEqual({ kind: "thread", threadId: "a" });
    const again = run(answered, { type: "notice", text: "Answer failed" }, loaded("req-a", SQUASH), open("a")).state;
    expect(again.nav.at(-1)).toMatchObject({ kind: "question", requestId: "req-a" });
  });
});

describe("triage", () => {
  test("after an answer the next asking thread's question opens, and after the last it goes back home", () => {
    const state = run(live(asking("a"), asking("b"), thread("c")), open("a"), loaded("req-a", SQUASH)).state;
    const toB = tapLabel(state, "Squash");
    expect(toB.state.nav).toEqual([HOME, { kind: "question", threadId: "b", requestId: "req-b", picked: [], full: false }]);
    expect(of(toB.effects, "t3.visit").map((e) => e.threadId)).toEqual(["b"]);
    expect(of(toB.effects, "t3.fetchQuestion")).toEqual([{ type: "t3.fetchQuestion", threadId: "b", requestId: "req-b" }]);
    const done = tapLabel(run(toB.state, loaded("req-b", SQUASH)).state, "Keep separate");
    expect(done.state.nav).toEqual([HOME]);
    expect(view(done.state).strip?.aside).toBe("Sent");
  });

  test("with nothing else asking it returns to the Thread it was opened from", () => {
    const fromThread = run(live(asking("a")), open("a"), double, tap, loaded("req-a", SQUASH)).state;
    expect(fromThread.nav.map((s) => s.kind)).toEqual(["home", "thread", "question"]);
    expect(tapLabel(fromThread, "Squash").state.nav).toEqual([HOME, { kind: "thread", threadId: "a" }]);
  });
});

describe("actions", () => {
  const onActions = (t: ThreadShell) => run(live(t), open(t.id), tap).state;

  test("only the rows that apply: Interrupt while working, after Talk", () => {
    expect(labels(onActions(thread("a", { status: "running" })))).toEqual(["Talk", "Interrupt", "Quick reply", "Settle"]);
    expect(labels(onActions(thread("a", { status: "completed" })))).toEqual(["Talk", "Quick reply", "Settle"]);
  });

  test("Interrupt stops the run and goes back to the Thread, saying Stopped", () => {
    const out = tapLabel(onActions(thread("a", { status: "running" })), "Interrupt");
    expect(of(out.effects, "t3.interrupt")).toEqual([{ type: "t3.interrupt", threadId: "a" }]);
    expect(out.state.nav.at(-1)).toEqual({ kind: "thread", threadId: "a" });
    expect(view(out.state).strip?.aside).toBe("Stopped");
  });

  test("Settle settles the thread and returns home, saying Settled", () => {
    const out = tapLabel(onActions(thread("a")), "Settle");
    expect(of(out.effects, "t3.settle")).toEqual([{ type: "t3.settle", threadId: "a" }]);
    expect(out.state.nav).toEqual([HOME]);
    expect(view(out.state).strip?.aside).toBe("Settled");
  });

  test("Talk listens for words to the thread", () => {
    const state = onActions(thread("a"));
    const out = tapLabel(state, "Talk");
    expect(out.state.nav).toEqual([...state.nav, { kind: "voice", take: 1 }]);
    expect(out.state.voice?.to).toEqual({ kind: "thread", threadId: "a" });
    expect(out.effects.map((e) => e.type)).toEqual(["voice.listen"]);
  });

  test("Quick reply lists five messages, says it will steer a working thread, and a tap sends one", () => {
    const quick = tapLabel(onActions(thread("a", { status: "running" })), "Quick reply").state;
    expect(labels(quick)).toEqual(["Continue", "Run the tests", "Commit it", "Explain briefly", "Stop and summarize"]);
    expect(view(quick).strip?.aside).toBe("steer ->");
    const out = tapLabel(quick, "Run the tests");
    expect(of(out.effects, "say")).toEqual([{ type: "say", to: { kind: "thread", threadId: "a" }, text: "Run the tests", offered: true }]);
    expect(out.state.nav.at(-1)).toEqual({ kind: "thread", threadId: "a" });
    expect(view(out.state).strip?.aside).toBe("Sent");
    expect(view(tapLabel(onActions(thread("a")), "Quick reply").state).strip?.aside).toBe("->");
  });

  test("a failure the driver reports shows plainly in the strip", () => {
    const out = run(onActions(thread("a")), { type: "notice", text: "Settle failed" });
    expect(view(out.state).strip?.aside).toBe("Settle failed");
    expect(of(out.effects, "notice.expire")).toHaveLength(1);
  });
});
