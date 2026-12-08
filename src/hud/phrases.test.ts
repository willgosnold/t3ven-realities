import { describe, expect, test } from "bun:test";
import { DEFAULT_REPLIES, learned, NO_PHRASES, removePhrase, remember, replies, setLearning, type Phrases, type Sent, type Situation } from "./phrases.ts";

// Invented history. Each send is [text, thread, situation]; later sends are newer.
let n = 0;
const send = (text: string, threadId: string, situation: Situation = "finished"): Sent => ({
  id: `m${++n}`,
  threadId,
  text,
  situation,
  at: new Date(Date.UTC(2026, 11, 1) + n * 60_000).toISOString(),
});
const book = (...sent: Sent[]): Phrases => remember(NO_PHRASES, sent);
const texts = (p: Phrases) => learned(p).map((x) => x.text);

describe("remember", () => {
  test("counts a message once however often it is read", () => {
    const m = send("push it", "a");
    const p = remember(remember(book(m, send("push it", "b")), [m]), [m]);
    expect(learned(p)[0]).toMatchObject({ text: "Push it", count: 2 });
  });

  test("keeps only short plain messages", () => {
    const p = book(
      send("rewrite the whole billing module to use the new money type", "a"),
      send("rewrite the whole billing module to use the new money type", "b"),
      send("fix src/auth.ts", "a"),
      send("fix src/auth.ts", "b"),
      send("do step 2", "a"),
      send("do step 2", "b"),
      send("look at README.md", "a"),
      send("look at README.md", "b"),
    );
    expect(p.sent).toEqual([]);
  });

  test("keeps the newest 100", () => {
    const many = Array.from({ length: 200 }, (_, i) => send(`phrase ${"abcdefghij"[i % 10]}${"abcdefghijklmnopqrst"[Math.floor(i / 10)]}`, "a"));
    const p = book(...many);
    expect(p.sent).toHaveLength(100);
    expect(p.sent[0]).toEqual(many.at(-1)!);
  });

  test("learns nothing while learning is off", () => {
    expect(remember(setLearning(NO_PHRASES, false), [send("push it", "a")]).sent).toEqual([]);
  });
});

describe("learned", () => {
  test("a message sent in one thread only is not a phrase, so a name that belongs to it never shows", () => {
    expect(texts(book(send("ask Priya about it", "a"), send("ask Priya about it", "a"), send("push it", "a"), send("push it", "b")))).toEqual(["Push it"]);
  });

  test("near duplicates are one phrase, shown the way the operator writes it most", () => {
    const p = book(send("commit", "a"), send("Commit this", "b"), send("commit it", "c"), send("commit it", "d"));
    expect(learned(p)).toEqual([
      { key: "commit", text: "Commit it", count: 4, last: expect.any(String), by: { finished: 4 } },
    ]);
  });

  test("most sent first, then most recent", () => {
    const p = book(send("yes", "a"), send("yes", "b"), send("try again", "a"), send("try again", "b"), send("try again", "c"), send("go on", "a"), send("go on", "b"));
    expect(texts(p)).toEqual(["Try again", "Go on", "Yes"]);
  });
});

describe("replies", () => {
  // What the operator says after a failure, after a finished run, and into a working thread.
  const history = book(
    send("show me the error", "a", "failed"),
    send("show me the error", "b", "failed"),
    send("try again", "a", "failed"),
    send("try again", "c", "failed"),
    send("commit this", "a"),
    send("commit it", "b"),
    send("commit", "c"),
    send("push it", "a"),
    send("push it", "c"),
    send("keep it small", "b", "working"),
    send("keep it small", "d", "working"),
  );

  test("a failed thread leads with what the operator says after a failure", () => {
    expect(replies(history, "failed", null)).toEqual(["Try again", "Show me the error", "Commit", "Keep it small", "Push it"]);
  });

  test("a finished thread leads with what they say after a finish", () => {
    expect(replies(history, "finished", null)).toEqual(["Commit", "Push it", "Keep it small", "Try again", "Show me the error"]);
  });

  test("a situation with too little history ranks by overall frequency", () => {
    const thin = remember(history, [send("keep going", "a", "stopped"), send("keep going", "b")]);
    expect(replies(thin, "stopped", null)[0]).toBe("Commit");
  });

  test("the defaults fill what history leaves empty", () => {
    expect(replies(NO_PHRASES, "failed", null)).toEqual(DEFAULT_REPLIES);
    expect(replies(book(send("push it", "a"), send("push it", "b")), "finished", null)).toEqual(["Push it", "Continue", "Run the tests", "Commit it", "Explain briefly"]);
  });

  test("with T3 Code's suggestion, four rows follow it and none repeats it", () => {
    const rows = replies(history, "finished", "commit this");
    expect(rows).toEqual(["Push it", "Keep it small", "Try again", "Show me the error"]);
    expect(replies(NO_PHRASES, "finished", "Commit this")).toEqual(["Continue", "Run the tests", "Explain briefly", "Stop and summarize"]);
  });

  test("a removed phrase leaves the list, and turning learning off and on starts afresh", () => {
    const pruned = removePhrase(history, "commit");
    expect(replies(pruned, "finished", null)).not.toContain("Commit");
    expect(texts(pruned)).not.toContain("Commit");
    const off = setLearning(pruned, false);
    expect(replies(off, "failed", null)).toEqual(DEFAULT_REPLIES);
    expect(learned(off)).toEqual([]);
    expect(setLearning(off, true)).toEqual(NO_PHRASES);
  });
});
