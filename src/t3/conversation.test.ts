import { describe, expect, test } from "bun:test";
import { entries, held, withPage, type Earlier } from "./conversation.ts";
import { emptyFeed } from "./feed.ts";
import type { Said, ThreadFeed } from "./types.ts";

const you = (id: string, runId: string | null = null): Said => ({ id, by: "you", text: `asked ${id}`, runId, at: "" });
const agent = (id: string, runId: string | null, text = `said ${id}`): Said => ({ id, by: "agent", text, runId, at: "" });
const feedOf = (conversation: Said[], older: string | null): ThreadFeed => ({ ...emptyFeed("t"), conversation, older });
const ids = (said: readonly Said[]) => said.map((s) => s.id);

describe("entries: what the reader steps through", () => {
  test("every message sent, and each turn's last reply", () => {
    const said = [you("u1", "r1"), agent("a1", "r1"), agent("a2", "r1"), you("u2", "r2"), agent("a3", "r2")];
    expect(ids(entries(said, null))).toEqual(["u1", "a2", "u2", "a3"]);
  });

  test("a steer mid-turn stays in place, and the turn's reply is the last after it", () => {
    const said = [you("u1", "r1"), agent("a1", "r1"), you("s1", "r1"), agent("a2", "r1")];
    expect(ids(entries(said, null))).toEqual(["u1", "s1", "a2"]);
  });

  test("a reply with no words never stands for its turn: the last one with words does", () => {
    const said = [you("u1", "r1"), agent("a1", "r1"), agent("a2", "r1", "  ")];
    expect(ids(entries(said, null))).toEqual(["u1", "a1"]);
  });

  test("the running turn's replies stay out, since the ticker shows them", () => {
    const said = [you("u1", "r1"), agent("a1", "r1"), you("u2", "r2"), agent("a2", "r2")];
    expect(ids(entries(said, "r2"))).toEqual(["u1", "a1", "u2"]);
  });

  test("history a moved thread brought has no runs: each reply since a message sent is one turn", () => {
    const said = [you("u1"), agent("a1", null), agent("a2", null), you("u2"), agent("a3", null), you("u3", "r1"), agent("a4", "r1")];
    expect(ids(entries(said, null))).toEqual(["u1", "a2", "u2", "a3", "u3", "a4"]);
  });

  test("words another agent sent count as sent, and an empty message is not an entry", () => {
    const said: Said[] = [{ ...you("u1", "r1"), by: "sent" }, { ...you("u2", "r1"), text: "" }];
    expect(ids(entries(said, null))).toEqual(["u1"]);
  });
});

describe("held: the pages read and the window, oldest first", () => {
  const window = [you("u5", "r5"), agent("a5", "r5")];

  test("with no pages, the window and its own cursor", () => {
    expect(held(feedOf(window, "c5"))).toEqual({ said: window, older: "c5", failed: false });
  });

  test("a page before the window goes first, with its own cursor, and a message in both shows once", () => {
    const feed = feedOf(window, "c5");
    const earlier = withPage(undefined, feed, "c5", { said: [you("u4", "r4"), agent("a4", "r4"), you("u5", "r5")], older: "c4" });
    expect(ids(held(feed, earlier).said)).toEqual(["u4", "a4", "u5", "a5"]);
    expect(held(feed, earlier).older).toBe("c4");
    const first = withPage(earlier, feed, "c4", { said: [you("u3", "r3")], older: null });
    expect(ids(held(feed, first).said)).toEqual(["u3", "u4", "a4", "u5", "a5"]);
    expect(held(feed, first).older).toBeNull();
  });

  test("a page that is not the one before what is held changes nothing", () => {
    const feed = feedOf(window, "c5");
    const earlier = withPage(undefined, feed, "c5", { said: [you("u4", "r4")], older: "c4" });
    expect(withPage(earlier, feed, "c5", { said: [you("u0", "r0")], older: null })).toBe(earlier);
    expect(withPage(undefined, feed, "stale", { said: [you("u0", "r0")], older: null })).toBeUndefined();
  });

  test("a failed read says so for that cursor until a page comes or the failure is cleared", () => {
    const feed = feedOf(window, "c5");
    const failed = withPage(undefined, feed, "c5", null);
    expect(held(feed, failed)).toMatchObject({ older: "c5", failed: true });
    expect(held(feed, { ...failed!, failed: null }).failed).toBe(false);
    const landed = withPage(failed, feed, "c5", { said: [you("u4", "r4")], older: "c4" });
    expect(held(feed, landed)).toMatchObject({ older: "c4", failed: false });
  });

  test("pages whose window message left the window no longer join it: the window's cursor applies again", () => {
    const earlier: Earlier = { said: [you("u1", "r1")], joins: "u5", older: "c1", failed: null };
    const moved = feedOf([you("u9", "r9"), agent("a9", "r9")], "c9");
    expect(held(moved, earlier)).toEqual({ said: moved.conversation, older: "c9", failed: false });
  });
});
