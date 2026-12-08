import { describe, expect, test } from "bun:test";
import type { ThreadShell } from "../t3/types.ts";
import { acceptDigest, decodeDigest, digestLines, freeDigest } from "./digest.ts";

describe("acceptDigest takes a model's reply only when it is a digest as written", () => {
  test("one to four plain lines of at most 40 characters", () => {
    expect(acceptDigest("Rate limit added\n100 a minute per token\n4 tests pass\n")).toEqual(["Rate limit added", "100 a minute per token", "4 tests pass"]);
    expect(acceptDigest("Done")).toEqual(["Done"]);
  });

  const refused: [string, string][] = [
    ["empty", "   "],
    ["five lines", "a\nb\nc\nd\ne"],
    ["a line over 40", "x".repeat(41)],
    ["a blank line inside", "Done\n\nTests pass"],
    ["a bullet", "- Done\n- Tests pass"],
    ["bold", "**Done**"],
    ["code", "Wrote `fib.py`"],
    ["a heading", "# Done"],
    ["a label line", "HUD:\nDone"],
    ["non-ASCII", "Tests ✅"],
    ["a link", "See [the PR](https://x)"],
  ];
  for (const [name, raw] of refused) test(`refuses ${name}`, () => expect(acceptDigest(raw)).toBeNull());
});

describe("freeDigest finds the replies that need no model call", () => {
  test("a reply that fits four lines of 40 once its markdown is gone is its own digest", () => {
    expect(freeDigest("**Done.** Tests pass.\n\nBranch `t3/fix`")).toEqual({ lines: ["Done. Tests pass.", "Branch t3/fix"], source: "fits" });
  });
  test("an old reply's HUD block is its digest, and its NEXT lines are not", () => {
    expect(freeDigest("A long story.\n\nHUD:\nInstall failed\nNeeds node 24\nNEXT:\nRetry on node 24")).toEqual({ lines: ["Install failed", "Needs node 24"], source: "block" });
  });
  test("a longer reply needs a model", () => {
    expect(freeDigest("Added a token bucket in front of the public routes: 100 requests a minute per token.")).toBeNull();
    expect(freeDigest("a\nb\nc\nd\ne")).toBeNull();
  });
});

const shell = (latestRunId: string): ThreadShell => ({
  id: "a", projectId: "p", title: "t", status: "completed", pendingRuntimeRequest: null, lastError: null,
  updatedAt: "2026-12-08T00:00:00.000Z", settledAt: null, settledOverride: null, archivedAt: null, parentThreadId: null, latestRunId,
});

test("a screen leads with a model's digest only while its run is the thread's latest", () => {
  const d = { threadId: "a", runId: "r1", lines: ["Rate limit added"], source: "model" as const };
  expect(digestLines(shell("r1"), d)).toEqual(["Rate limit added"]);
  expect(digestLines(shell("r2"), d)).toBeNull();
  expect(digestLines(shell("r1"), { ...d, source: "fits" })).toBeNull();
  expect(digestLines(shell("r1"), null)).toBeNull();
});

test("decodeDigest keeps only what a card can show", () => {
  const d = { threadId: "a", runId: "r1", lines: ["Done"], source: "model" };
  expect(decodeDigest(d)).toEqual(d as never);
  expect(decodeDigest({ ...d, lines: ["x".repeat(41)] })).toBeNull();
  expect(decodeDigest({ ...d, source: "guess" })).toBeNull();
  expect(decodeDigest("Done")).toBeNull();
});
