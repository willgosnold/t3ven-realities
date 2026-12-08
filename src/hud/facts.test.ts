import { describe, expect, test } from "bun:test";
import type { PullRequest } from "../t3/types.ts";
import { factRows, factsLine } from "./facts.ts";
import { view } from "./loop.ts";
import { grid } from "./page.ts";
import { G2 } from "../surface/profile.ts";

const BODY = grid(G2).body;
import { asking, failed, finished, labels, live, openFromNow, readOf, run, tapLabel, textOf } from "./screens/fixtures.ts";
import { top, type Msg } from "./state.ts";

const pr = (over: Partial<PullRequest> = {}): PullRequest => ({
  number: 12, state: "open", checks: "passing", diff: { additions: 120, deletions: 30, files: 4 }, ...over,
});
const line = (p: PullRequest | null, px = BODY.width) => factsLine(finished("a", { pullRequest: p }), px);

describe("the facts line", () => {
  test("says the PR, its checks and what it changed", () => {
    expect(line(pr())).toBe("PR #12 checks pass  +120 -30  4 files");
    expect(line(pr({ checks: "failing" }))).toBe("PR #12 checks fail  +120 -30  4 files");
    expect(line(pr({ checks: "pending" }))).toBe("PR #12 checks running  +120 -30  4 files");
  });

  test("says the state where checks do not", () => {
    expect(line(pr({ checks: null }))).toBe("PR #12 open  +120 -30  4 files");
    expect(line(pr({ state: "draft", checks: null }))).toBe("PR #12 draft  +120 -30  4 files");
    expect(line(pr({ state: "draft" }))).toBe("PR #12 draft  checks pass  +120 -30  4 files");
    expect(line(pr({ state: "merged" }))).toBe("PR #12 merged  +120 -30  4 files");
    expect(line(pr({ state: "closed", checks: "failing" }))).toBe("PR #12 closed  +120 -30  4 files");
  });

  test("never shows a zero, and says one file", () => {
    expect(line(pr({ diff: { additions: 0, deletions: 0, files: 0 } }))).toBe("PR #12 checks pass");
    expect(line(pr({ diff: { additions: 5, deletions: 0, files: 1 } }))).toBe("PR #12 checks pass  +5 -0  1 file");
    expect(line(pr({ diff: null }))).toBe("PR #12 checks pass");
  });

  test("a PR T3 Code has not read yet is its number alone", () => {
    expect(line({ number: 7, state: null, checks: null, diff: null })).toBe("PR #7");
  });

  test("is absent without a PR", () => {
    expect(line(null)).toBeNull();
    expect(factsLine(finished("a"), BODY.width)).toBeNull();
  });

  test("drops the file count, then the line count, before it overflows", () => {
    const big = pr({ number: 12345, checks: "pending", diff: { additions: 123456, deletions: 654321, files: 999 } });
    expect(line(big, 300)).toBe("PR #12345 checks running");
  });
});

describe("the rows the facts add to a card's menu", () => {
  test("a finished thread whose PR is open and green offers Merge it", () => {
    expect(factRows(finished("a", { pullRequest: pr() }))).toEqual(["Merge it"]);
  });

  test("failing checks offer Fix the checks, finished or failed", () => {
    expect(factRows(finished("a", { pullRequest: pr({ checks: "failing" }) }))).toEqual(["Fix the checks"]);
    expect(factRows(failed("a", { pullRequest: pr({ checks: "failing", state: "draft" }) }))).toEqual(["Fix the checks"]);
  });

  test("nothing to merge while checks run, on a draft, a merged PR, a failed run or a question", () => {
    expect(factRows(finished("a", { pullRequest: pr({ checks: "pending" }) }))).toEqual([]);
    expect(factRows(finished("a", { pullRequest: pr({ state: "draft" }) }))).toEqual([]);
    expect(factRows(finished("a", { pullRequest: pr({ state: "merged" }) }))).toEqual([]);
    expect(factRows(failed("a", { pullRequest: pr() }))).toEqual([]);
    expect(factRows(asking("a", { pullRequest: pr({ checks: "failing" }) }))).toEqual([]);
    expect(factRows(finished("a"))).toEqual([]);
  });
});

describe("facts on Now and on the thread", () => {
  const tap: Msg = { type: "tap", target: null };
  const green = finished("a", { latestRunId: "r1", pullRequest: pr() });
  const reply: Msg = { type: "t3.read", threadId: "a", stop: green.updatedAt, feed: readOf(green, "HUD: merged the fix.\nAll tests pass.") };

  test("the card shows the line under the title, then the outcome", () => {
    const text = textOf(view(run(live([green]), reply).state));
    expect(text.split("\n")[1]).toBe("PR #12 checks pass  +120 -30  4 files");
  });

  test("Merge it sits after the suggestion and before Open, and a tap sends those words", () => {
    const suggest: Msg = { type: "t3.suggestion", threadId: "a", suggestion: { runId: "r1", text: "commit this" } };
    const menu = run(live([green]), suggest, tap).state;
    expect(labels(view(menu))).toEqual(['Send "commit this"', "Merge it", "Open", "Talk", "Snooze", "Settle"]);
    const out = tapLabel(menu, "Merge it", view);
    expect(out.effects).toContainEqual({ type: "say", to: { kind: "thread", threadId: "a" }, text: "Merge it", offered: true });
    expect(top(out.state).kind).toBe("home");
  });

  test("the thread screen leads with the line", () => {
    const state = live([green]);
    const opened = run(state, ...openFromNow(state, "a"), reply).state;
    expect(top(opened).kind).toBe("thread");
    expect(textOf(view(opened)).split("\n")[0]).toBe("PR #12 checks pass  +120 -30  4 files");
  });
});
