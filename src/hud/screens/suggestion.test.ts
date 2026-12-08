import { describe, expect, test } from "bun:test";
import { view } from "../loop.ts";
import { top, type Msg, type State } from "../state.ts";
import { changed, finished, labels, live, openFromNow, run, tapLabel, textOf, thread } from "./fixtures.ts";

const tap: Msg = { type: "tap", target: null };
const suggest = (text: string, runId = "r1"): Msg => ({ type: "t3.suggestion", threadId: "a", suggestion: { runId, text } });
const done = finished("a", { latestRunId: "r1" });

/** Now with thread `a` finished, its suggestion in, and its card's menu open. */
const menu = (...msgs: Msg[]): State => run(live([done]), ...msgs, tap).state;

describe("the card's menu", () => {
  test("leads with T3 Code's suggestion, and a tap sends it and goes back to the deck", () => {
    const state = menu(suggest("commit this"));
    expect(labels(view(state))).toEqual(['Send "commit this"', "Open", "Talk", "Snooze", "Settle"]);
    const out = tapLabel(state, 'Send "commit this"', view);
    expect(out.effects).toContainEqual({ type: "say", to: { kind: "thread", threadId: "a" }, text: "commit this", offered: true });
    expect(top(out.state).kind).toBe("home");
    expect(view(out.state).strip?.aside).toBe("Sent");
  });

  test("has no suggestion row without one, or with one from an earlier run", () => {
    expect(labels(view(menu()))).toEqual(["Open", "Talk", "Snooze", "Settle"]);
    expect(labels(view(menu(suggest("commit this", "r0"))))).toEqual(["Open", "Talk", "Snooze", "Settle"]);
  });

  test("drops the row once the thread runs again", () => {
    const state = run(menu(suggest("commit this")), changed({ ...done, status: "running", latestRunId: "r2" })).state;
    expect(labels(view(state))).not.toContain('Send "commit this"');
  });

  test("a suggestion cut to fit its row shows whole before it goes, and a tap there sends it", () => {
    const text = "apply the same rate limit to the stripe and github webhook handlers and add a test for each";
    const state = menu(suggest(text));
    const row = labels(view(state))[0]!;
    expect(row.length).toBeLessThanOrEqual(63);
    expect(row).toStartWith('Send "apply the same');
    expect(row).toEndWith('..."');
    const shown = tapLabel(state, row, view);
    expect(shown.effects.filter((e) => e.type === "say")).toEqual([]);
    expect(textOf(view(shown.state))).toBe("apply the same rate limit to the stripe and github webhook\nhandlers and add a test for each");
    expect(view(shown.state).hint).toStartWith("Tap sends.");
    expect(run(shown.state, tap).effects).toContainEqual({ type: "say", to: { kind: "thread", threadId: "a" }, text, offered: true });
  });

  test("the suggestion is asked for while the card is on Now, and kept while its menu is open", () => {
    const now = run(live([done]));
    const wanted = { type: "t3.subscribeSuggestion", threadId: "a" };
    expect(run(now.state, { type: "clock", now: now.state.now }).state.issued.has(JSON.stringify(wanted))).toBe(true);
    const opened = run(now.state, tap);
    expect(opened.effects).not.toContainEqual({ type: "cancel", effect: wanted });
    expect(opened.effects).not.toContainEqual(wanted);
  });
});

describe("quick reply", () => {
  const onQuick = (...msgs: Msg[]) => {
    const now = live([thread("a", { status: "completed", latestRunId: "r1" })]);
    const actions = run(now, ...msgs, ...openFromNow(now, "a"), tap).state;
    return tapLabel(actions, "Quick reply", view).state;
  };

  test("puts the suggestion first, quoted, above the canned replies, five rows in all", () => {
    const state = onQuick(suggest("do step 3"));
    expect(labels(view(state))).toEqual(['"do step 3"', "Continue", "Run the tests", "Commit it", "Explain briefly"]);
    expect(tapLabel(state, '"do step 3"', view).effects).toContainEqual({ type: "say", to: { kind: "thread", threadId: "a" }, text: "do step 3", offered: true });
  });

  test("a long suggestion shows whole before it goes", () => {
    const text = "apply the same rate limit to the stripe and github webhook handlers and add a test for each";
    const shown = tapLabel(onQuick(suggest(text)), labels(view(onQuick(suggest(text))))[0]!, view);
    expect(shown.effects.filter((e) => e.type === "say")).toEqual([]);
    expect(run(shown.state, tap).effects).toContainEqual({ type: "say", to: { kind: "thread", threadId: "a" }, text, offered: true });
  });

  test("a canned reply that says what the suggestion says is left out", () => {
    expect(labels(view(onQuick(suggest("commit this"))))).toEqual(['"commit this"', "Continue", "Run the tests", "Explain briefly", "Stop and summarize"]);
  });

  test("falls back to the canned replies alone", () => {
    expect(labels(view(onQuick()))).toEqual(["Continue", "Run the tests", "Commit it", "Explain briefly", "Stop and summarize"]);
  });
});
