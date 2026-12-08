import { expect, test } from "bun:test";
import { view } from "./loop.ts";
import { destinationLabel } from "./open.ts";
import type { Destination, Msg, State } from "./state.ts";
import type { Question } from "../t3/types.ts";
import { asking, finished, items, live, run, working } from "./screens/fixtures.ts";

const tap: Msg = { type: "tap", target: null };
const talkTo = (state: State, label: string): Destination | null => {
  const target = items(view(state)).find((i) => i.label === label)?.target;
  return target?.kind === "talk" ? target.to : null;
};
const squash: Question = { id: "squash", header: "", question: "Squash?", options: [{ label: "Squash", value: "squash", description: "" }], multiSelect: false, allowCustomAnswer: true };

test("every Talk row and Say it carries where the words go, and the label names it", () => {
  const card = run(live([finished("a")]), tap).state;
  expect(talkTo(card, "Talk")).toEqual({ kind: "thread", threadId: "a" });
  expect(destinationLabel(card, { kind: "thread", threadId: "a" })).toBe("web: a");

  const base = run(live([working("w", 1)]), tap).state;
  expect(talkTo(base, "Talk to T-3PO")).toEqual({ kind: "t3po" });
  expect(destinationLabel(base, { kind: "t3po" })).toBe("T-3PO");

  const actions = run(card, { type: "tap", target: { kind: "card", threadId: "a", action: "open" } }, tap).state;
  expect(talkTo(actions, "Talk")).toEqual({ kind: "thread", threadId: "a" });

  const q = asking("q");
  const question = run(live([q]), { type: "t3.question", requestId: "q-q", questions: [squash] }, tap, { type: "tap", target: { kind: "card", threadId: "q", action: "open" } }).state;
  const answer = talkTo(question, "Say it");
  expect(answer).toEqual({ kind: "answer", threadId: "q", requestId: "q-q", questionId: "squash" });
  expect(destinationLabel(question, answer!)).toBe("web: q");
});
