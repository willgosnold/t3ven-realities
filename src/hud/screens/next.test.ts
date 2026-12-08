// The replies an agent offers under its HUD block, as rows of the card's menu and of Quick reply.
import { describe, expect, test } from "bun:test";
import type { PullRequest, ThreadShell } from "../../t3/types.ts";
import { view } from "../loop.ts";
import { NO_PHRASES, remember, type Sent } from "../phrases.ts";
import { top, type Msg, type State } from "../state.ts";
import { changed, failed, finished, iso, labels, live, MIN, openFromNow, readOf, run, T0, tapLabel, textOf, working } from "./fixtures.ts";

const tap: Msg = { type: "tap", target: null };
const read = (t: ThreadShell, reply: string): Msg => ({ type: "t3.read", threadId: t.id, stop: t.updatedAt, feed: readOf(t, reply) });
const suggest = (text: string): Msg => ({ type: "t3.suggestion", threadId: "a", suggestion: { runId: "r1", text } });
const green: PullRequest = { number: 12, state: "open", checks: "passing", diff: null };

const DONE = "Rate limit added.\n\nHUD:\nRate limit added\n4 tests pass\nNEXT:\nCommit and push it\nAdd a test for the burst case";
const FAILED = "pnpm install failed.\n\nHUD:\nInstall failed\nNeeds node 24\nNEXT:\nRetry on node 24\nSkip the node bump";
const ASKED = "Two migrations are new.\n\nHUD:\nNothing changed yet\nSquash or keep?\nNEXT:\nSquash them into one\nKeep them separate";

/** Now with thread `t`'s reply read and its card's menu open. */
const menu = (t: ThreadShell, reply: string, ...msgs: Msg[]): State => run(live([t]), read(t, reply), ...msgs, tap).state;
const done = finished("a", { latestRunId: "r1" });

describe("the card's menu", () => {
  test("a finished card leads with the agent's replies, and a tap sends one and goes back to Now", () => {
    const state = menu(done, DONE);
    expect(labels(view(state))).toEqual(['Send "Commit and push it"', 'Send "Add a test for the burst case"', "Open", "Talk", "Snooze", "Settle"]);
    const out = tapLabel(state, 'Send "Add a test for the burst case"', view);
    expect(out.effects).toContainEqual({ type: "say", to: { kind: "thread", threadId: "a" }, text: "Add a test for the burst case" });
    expect(top(out.state).kind).toBe("home");
    expect(view(out.state).strip?.aside).toBe("Sent");
  });

  test("a failed card and a card that asks in prose get their replies, where T3 Code suggests nothing", () => {
    expect(labels(view(menu(failed("a"), FAILED))).slice(0, 2)).toEqual(['Send "Retry on node 24"', 'Send "Skip the node bump"']);
    expect(labels(view(menu(done, ASKED))).slice(0, 2)).toEqual(['Send "Squash them into one"', 'Send "Keep them separate"']);
  });

  test("the order is the agent's replies, T3 Code's suggestion, then what the facts call for, near duplicates once", () => {
    const t = finished("a", { latestRunId: "r1", pullRequest: green });
    expect(labels(view(menu(t, DONE, suggest("push it"))))).toEqual([
      'Send "Commit and push it"', 'Send "Add a test for the burst case"', 'Send "push it"', "Merge it", "Open", "Talk", "Snooze", "Settle",
    ]);
    const merge = "HUD:\nPR #12 green\nNEXT:\nMerge it\nCommit this";
    expect(labels(view(menu(t, merge, suggest("commit this"))))).toEqual(['Send "Merge it"', 'Send "Commit this"', "Open", "Talk", "Snooze", "Settle"]);
  });

  test("T3 Code's suggestion that paraphrases an option is left out, and options that differ by a number both stay", () => {
    const live = "HUD:\nNo tests\nNEXT:\nAdd a test for hello.py that checks it prints hello, then run it.";
    expect(labels(view(menu(done, live, suggest("add a test for hello.py that checks the output")))).filter((l) => l.startsWith("Send"))).toHaveLength(1);
    expect(labels(view(menu(done, "HUD:\nTwo names\nNEXT:\nGo with 1\nGo with 2", suggest("push it")))).slice(0, 3)).toEqual(['Send "Go with 1"', 'Send "Go with 2"', 'Send "push it"']);
  });

  test("five reply rows at most: three from the agent, the suggestion and one fact fill them", () => {
    const t = finished("a", { latestRunId: "r1", pullRequest: green });
    const three = "HUD:\nDone\nNEXT:\nShip it\nWrite the changelog\nTag a release";
    const rows = labels(view(menu(t, three, suggest("push it"))));
    expect(rows).toEqual(['Send "Ship it"', 'Send "Write the changelog"', 'Send "Tag a release"', 'Send "push it"', "Merge it", "Open", "Talk", "Snooze", "Settle"]);
  });

  test("a reply too long for its row shows whole on the confirm page before it goes", () => {
    const text = "Apply the same limit to the stripe and github webhook handlers and test each";
    const state = menu(done, `HUD:\nDone\nNEXT:\n${text}`);
    const row = labels(view(state))[0]!;
    expect(row).toEndWith('..."');
    const shown = tapLabel(state, row, view);
    expect(shown.effects.filter((e) => e.type === "say")).toEqual([]);
    expect(textOf(view(shown.state))).toContain("stripe and github");
    expect(run(shown.state, tap).effects).toContainEqual({ type: "say", to: { kind: "thread", threadId: "a" }, text });
  });

  test("no rows from a reply with no block, a malformed block, or a reply older than the latest run", () => {
    const plain = ["Open", "Talk", "Snooze", "Settle"];
    expect(labels(view(menu(done, "All done, no block.")))).toEqual(plain);
    expect(labels(view(menu(done, "HUD:\nDone\nNEXT:\na\nb\nc\nd")))).toEqual(plain);
    const rerun = finished("a", { latestRunId: "r2", latestRunStartedAt: iso(T0 + MIN) });
    expect(labels(view(menu(rerun, DONE)))).toEqual(plain);
  });

  test("the rows go once the thread works again", () => {
    const state = run(menu(done, DONE), changed(working("a", 0, { latestRunId: "r2" }))).state;
    expect(labels(view(state)).join()).not.toContain("Commit and push it");
  });

  test("T-3PO's card keeps Undo first, above its replies", () => {
    const t3po = finished("t3po", { title: "T-3PO", tags: ["T-3PO"], latestRunStartedAt: iso(T0 - 5 * MIN), latestRunCompletedAt: iso(T0 - 4 * MIN), updatedAt: iso(T0 - 4 * MIN) });
    const child = working("child", 4, { createdAt: iso(T0 - 4.5 * MIN) });
    const reply = "HUD:\nStarted: fix the header\nin web\nNEXT:\nAlso make the footer blue";
    const state = run(live([t3po, child]), read(t3po, reply), tap).state;
    expect(labels(view(state)).slice(0, 2)).toEqual(["Undo", 'Send "Also make the footer blue"']);
  });
});

describe("quick reply", () => {
  let n = 0;
  const sent = (text: string, threadId: string): Sent => ({ id: `m${++n}`, threadId, text, situation: "finished", at: iso(T0 - 60 * MIN + n * MIN) });
  const phrases: Msg = { type: "phrases", phrases: remember(NO_PHRASES, [sent("keep going", "x"), sent("keep going", "y")]) };

  const quickOn = (reply: string, ...msgs: Msg[]) => {
    const now = run(live([done]), read(done, reply), ...msgs).state;
    const actions = run(now, ...openFromNow(now, "a"), tap).state;
    return tapLabel(actions, "Quick reply", view).state;
  };

  test("leads with the agent's replies, then the suggestion, then the operator's phrases and the defaults, five in all", () => {
    expect(labels(view(quickOn(DONE, suggest("push it"), phrases)))).toEqual([
      '"Commit and push it"', '"Add a test for the burst case"', '"push it"', "Keep going", "Continue",
    ]);
  });

  test("a default that says what the agent offered shows once", () => {
    expect(labels(view(quickOn("HUD:\nDone\nNEXT:\nRun the tests")))).toEqual(['"Run the tests"', "Continue", "Commit it", "Explain briefly", "Stop and summarize"]);
  });

  test("a tap sends the agent's words to the thread", () => {
    const out = tapLabel(quickOn(DONE), '"Commit and push it"', view);
    expect(out.effects).toContainEqual({ type: "say", to: { kind: "thread", threadId: "a" }, text: "Commit and push it" });
  });
});

describe("after a cold start", () => {
  // Every wake can be a cold start. The stack comes back once the shell is in, with Now's first card read.
  const newer = finished("b", { updatedAt: iso(T0 - MIN) });
  const older = finished("a", { latestRunId: "r1", updatedAt: iso(T0 - 5 * MIN) });

  test("a card's menu reads its reply, so the agent's replies come back", () => {
    const back = run(live([newer, older]), { type: "nav.restore", screens: [{ kind: "card", threadId: "a" }] });
    expect(back.effects).toContainEqual({ type: "t3.read", threadId: "a", stop: older.updatedAt });
    expect(labels(view(run(back.state, read(older, DONE)).state)).slice(0, 2)).toEqual(['Send "Commit and push it"', 'Send "Add a test for the burst case"']);
  });

  test("Quick reply reads the reply too", () => {
    const screens = [{ kind: "thread", threadId: "a" }, { kind: "actions", threadId: "a" }, { kind: "quick", threadId: "a" }] as const;
    const back = run(live([newer, older]), { type: "nav.restore", screens: [...screens] });
    expect(back.effects).toContainEqual({ type: "t3.read", threadId: "a", stop: older.updatedAt });
    expect(labels(view(run(back.state, read(older, DONE)).state)).slice(0, 2)).toEqual(['"Commit and push it"', '"Add a test for the burst case"']);
  });
});
