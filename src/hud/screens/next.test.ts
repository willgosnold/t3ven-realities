// The rows that send words, on the card's menu and in Quick reply: T3 Code's suggestion first,
// then what the facts call for, then the operator's phrases and the defaults. An old reply's
// NEXT lines are never rows.
import { describe, expect, test } from "bun:test";
import type { PullRequest, ThreadShell } from "../../t3/types.ts";
import { view } from "../loop.ts";
import { NO_PHRASES, remember, type Sent } from "../phrases.ts";
import { top, type Msg, type State } from "../state.ts";
import { changed, failed, finished, iso, labels, live, MIN, openFromNow, readOf, run, T0, tapLabel, textOf, working } from "./fixtures.ts";

const tap: Msg = { type: "tap", target: null };
const read = (t: ThreadShell, reply: string): Msg => ({ type: "t3.read", threadId: t.id, stop: t.updatedAt, feed: readOf(t, reply) });
const suggest = (text: string, threadId = "a"): Msg => ({ type: "t3.suggestion", threadId, suggestion: { runId: "r1", text } });
const green: PullRequest = { number: 12, state: "open", checks: "passing", diff: null };

const DONE = "Rate limit added. Each token gets 100 requests a minute. Four new tests pass.";
/** A reply from before the digest service, with a block that asked for rows. */
const OLD = "Rate limit added.\n\nHUD:\nRate limit added\n4 tests pass\nNEXT:\nCommit and push it\nAdd a test for the burst case";

/** Now with thread `t`'s reply read and its card's menu open. */
const menu = (t: ThreadShell, reply: string, ...msgs: Msg[]): State => run(live([t]), read(t, reply), ...msgs, tap).state;
const done = finished("a", { latestRunId: "r1" });
const plain = ["Open", "Talk", "Snooze", "Settle"];

describe("the card's menu", () => {
  test("a finished card leads with T3 Code's suggestion, and a tap sends it as said and goes back to Now", () => {
    const state = menu(done, DONE, suggest("commit this"));
    expect(labels(view(state))).toEqual(['Send "commit this"', ...plain]);
    const out = tapLabel(state, 'Send "commit this"', view);
    expect(out.effects).toContainEqual({ type: "say", to: { kind: "thread", threadId: "a" }, text: "commit this", offered: true });
    expect(top(out.state).kind).toBe("home");
    expect(view(out.state).strip?.aside).toBe("Sent");
  });

  test("the order is T3 Code's suggestion, then what the facts call for, near duplicates once", () => {
    const t = finished("a", { latestRunId: "r1", pullRequest: green });
    expect(labels(view(menu(t, DONE, suggest("push it"))))).toEqual(['Send "push it"', "Merge it", ...plain]);
    expect(labels(view(menu(t, DONE, suggest("merge it"))))).toEqual(['Send "merge it"', ...plain]);
  });

  test("an old reply's NEXT lines are never rows, and its block stays off the card", () => {
    const state = menu(done, OLD);
    expect(labels(view(state))).toEqual(plain);
  });

  test("with no suggestion, as after a failure or an ask in prose, the menu still answers, talks and opens", () => {
    expect(labels(view(menu(failed("a"), "pnpm install failed.")))).toEqual(plain);
  });

  test("a suggestion too long for its row shows whole on the confirm page before it goes", () => {
    const text = "Apply the same limit to the stripe and github webhook handlers and test each";
    const state = menu(done, DONE, suggest(text));
    const row = labels(view(state))[0]!;
    expect(row).toEndWith('..."');
    const shown = tapLabel(state, row, view);
    expect(shown.effects.filter((e) => e.type === "say")).toEqual([]);
    expect(textOf(view(shown.state))).toContain("stripe and github");
    expect(run(shown.state, tap).effects).toContainEqual({ type: "say", to: { kind: "thread", threadId: "a" }, text, offered: true });
  });

  test("the suggestion goes once the thread works again", () => {
    const state = run(menu(done, DONE, suggest("commit this")), changed(working("a", 0, { latestRunId: "r2" }))).state;
    expect(labels(view(state)).join()).not.toContain("commit this");
  });

  test("T-3PO's card keeps Undo first, above its suggestion", () => {
    const t3po = finished("t3po", { title: "T-3PO", tags: ["T-3PO"], latestRunId: "r1", latestRunStartedAt: iso(T0 - 5 * MIN), latestRunCompletedAt: iso(T0 - 4 * MIN), updatedAt: iso(T0 - 4 * MIN) });
    const child = working("child", 4, { createdAt: iso(T0 - 4.5 * MIN) });
    const state = run(live([t3po, child]), read(t3po, "Started: fix the header\nin web"), suggest("also make the footer blue", "t3po"), tap).state;
    expect(labels(view(state)).slice(0, 2)).toEqual(["Undo", 'Send "also make the footer blue"']);
  });
});

describe("quick reply", () => {
  let n = 0;
  const sent = (text: string, threadId: string): Sent => ({ id: `m${++n}`, threadId, text, situation: "finished", at: iso(T0 - 60 * MIN + n * MIN) });
  const phrases: Msg = { type: "phrases", phrases: remember(NO_PHRASES, [sent("keep going", "x"), sent("keep going", "y")]) };

  const quickOn = (t: ThreadShell, reply: string, ...msgs: Msg[]) => {
    const now = run(live([t]), read(t, reply), ...msgs).state;
    const actions = run(now, ...openFromNow(now, t.id), tap).state;
    return tapLabel(actions, "Quick reply", view).state;
  };

  test("leads with the suggestion, then the facts, then the operator's phrases and the defaults, five in all", () => {
    const t = finished("a", { latestRunId: "r1", pullRequest: green });
    expect(labels(view(quickOn(t, DONE, suggest("push it"), phrases)))).toEqual(['"push it"', "Merge it", "Keep going", "Continue", "Run the tests"]);
  });

  test("a default that says what T3 Code suggested shows once", () => {
    expect(labels(view(quickOn(done, DONE, suggest("Run the tests"))))).toEqual(['"Run the tests"', "Continue", "Commit it", "Explain briefly", "Stop and summarize"]);
  });

  test("an old reply's NEXT lines are not rows here either", () => {
    expect(labels(view(quickOn(done, OLD))).join()).not.toContain("burst case");
  });
});
