import { expect, test } from "bun:test";
import { view } from "./loop.ts";
import { asking, finished, live, openFromNow, run, textOf, working } from "./screens/fixtures.ts";
import { top, type Msg, type State } from "./state.ts";
import type { Question } from "../t3/types.ts";

const tap: Msg = { type: "tap", target: null };
const typed = (text: string): Msg => ({ type: "typed", text });
const strip = (state: State) => view(state).strip?.text;
const squash: Question = { id: "squash", header: "", question: "Squash?", options: [{ label: "Squash", value: "squash", description: "" }], multiSelect: false, allowCustomAnswer: true };

test("typed words wait on the confirm page, bound where a hold would send them, and a tap sends them", () => {
  const now = live([finished("a"), working("w", 2)]);
  const confirm = run(now, typed("  also add a test  "));
  expect(top(confirm.state).kind).toBe("voice");
  expect(strip(confirm.state)).toBe("-> web: a");
  expect(textOf(view(confirm.state))).toStartWith("also add a test");
  expect(confirm.state.voice?.phase).toEqual({ kind: "heard", text: "also add a test", sendsIn: null });
  expect(confirm.effects.filter((e) => e.type === "voice.listen")).toEqual([]);

  const sent = run(confirm.state, tap);
  expect(sent.effects).toContainEqual({ type: "say", to: { kind: "thread", threadId: "a" }, text: "also add a test" });
  expect(top(sent.state).kind).toBe("home");
});

test("typed on the base card goes to T-3PO, and typed to a question answers it", () => {
  const base = run(live([working("w", 2)]), typed("what is a rebase?")).state;
  expect(base.voice?.to).toEqual({ kind: "t3po" });

  const question = run(live([asking("q")]), { type: "t3.question", requestId: "q-q", questions: [squash] }, typed("keep them")).state;
  expect(question.voice?.to).toEqual({ kind: "answer", threadId: "q", requestId: "q-q", questionId: "squash" });
});

test("typed over a take replaces it: the mic closes and the take's late words are dropped", () => {
  const listening = run(live([finished("a")]), tap, { type: "hold.start" });
  expect(listening.state.voice?.phase.kind).toBe("listening");
  const replaced = run(listening.state, typed("stop and summarize"));
  expect(replaced.effects).toContainEqual({ type: "cancel", effect: { type: "voice.listen", take: 1, hints: listening.state.voice!.hints, context: [], revise: true } });
  expect(replaced.state.nav.filter((s) => s.kind === "voice")).toHaveLength(1);
  expect(replaced.state.voice).toMatchObject({ id: 2, to: { kind: "thread", threadId: "a" }, phase: { kind: "heard", text: "stop and summarize" } });
  const late = run(replaced.state, { type: "voice.final", take: 1, text: "old words", autoSend: false }).state;
  expect(late.voice?.phase).toEqual({ kind: "heard", text: "stop and summarize", sendsIn: null });
});

test("blank typed text does nothing", () => {
  const now = live([finished("a")]);
  expect(run(now, typed("   ")).state.nav).toEqual(now.nav);
});

test("typed words wake resting glasses and wait on the confirm page", () => {
  const awake = run(live([finished("a")]), { type: "rest.settings", settings: { afterMs: 30_000, count: true } });
  const timer = awake.effects.find((e) => e.type === "rest.timer");
  if (timer?.type !== "rest.timer") throw new Error("no rest timer");
  const resting = run(awake.state, { type: "rest.due", id: timer.id }).state;
  expect(resting.rest.kind).toBe("resting");
  const woken = run(resting, typed("also add a test")).state;
  expect(woken.rest.kind).toBe("awake");
  expect(strip(woken)).toBe("-> web: a");
});

test("typed words with an address go to T-3PO, shown without the phrase, and a bare one opens a take for T-3PO", () => {
  const now = live([working("w", 2)]);
  const thread = run(now, ...openFromNow(now, "w")).state;
  const confirm = run(thread, typed("Hey T-3PO, start the billing work")).state;
  expect(view(confirm).strip?.text).toBe("-> T-3PO");
  expect(textOf(view(confirm))).toStartWith("start the billing work");
  expect(run(confirm, { type: "tap", target: null }).effects.filter((e) => e.type === "say")).toEqual([{ type: "say", to: { kind: "t3po" }, text: "start the billing work" }]);
  const bare = run(thread, typed("T-3PO")).state;
  expect(bare.voice).toMatchObject({ to: { kind: "t3po" }, phase: { kind: "listening" } });
});
