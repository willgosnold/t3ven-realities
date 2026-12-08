import { expect, test } from "bun:test";
import { view } from "../loop.ts";
import { NO_PHRASES, remember, type Sent, type Situation } from "../phrases.ts";
import type { Msg, State } from "../state.ts";
import { failed, finished, labels, live, openFromNow, run, tapLabel } from "./fixtures.ts";

// Invented history: after a failure the operator asks for the error, after a finish they commit.
let n = 0;
const send = (text: string, threadId: string, situation: Situation): Sent => ({
  id: `m${++n}`, threadId, text, situation, at: new Date(Date.UTC(2026, 11, 1) + n * 60_000).toISOString(),
});
const phrases: Msg = {
  type: "phrases",
  phrases: remember(NO_PHRASES, [
    send("show me the error", "x", "failed"), send("show me the error", "y", "failed"),
    send("commit this", "x", "finished"), send("commit it", "y", "finished"),
  ]),
};

const quickOn = (id: string, state: State) => {
  const actions = run(state, ...openFromNow(state, id), { type: "tap", target: null }).state;
  return tapLabel(actions, "Quick reply", view).state;
};

test("Quick reply on a failed thread and on a finished one lead with what the operator says there", () => {
  const state = run(live([failed("f"), finished("d")]), phrases).state;
  expect(labels(view(quickOn("f", state)))).toEqual(["Show me the error", "Commit it", "Continue", "Run the tests", "Explain briefly"]);
  expect(labels(view(quickOn("d", state)))).toEqual(["Commit it", "Show me the error", "Continue", "Run the tests", "Explain briefly"]);
});

test("a tap sends the operator's phrase to the thread", () => {
  const state = quickOn("f", run(live([failed("f")]), phrases).state);
  expect(tapLabel(state, "Show me the error", view).effects).toContainEqual({ type: "say", to: { kind: "thread", threadId: "f" }, text: "Show me the error", offered: true });
});
