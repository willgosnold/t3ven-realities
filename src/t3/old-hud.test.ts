import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { OLD_HUD_SUFFIXES, extractHud, withoutHudSuffix } from "./old-hud.ts";

describe("extractHud on the shapes models write", () => {
  const cases: [string, string, string[], string][] = [
    ["plain", "Wrote it.\n\nHUD:\nhello.txt added\ntests: none", ["hello.txt added", "tests: none"], "Wrote it."],
    ["bold marker", "Done.\n\n**HUD:**\n- Tests pass\n- Branch t3po/hello", ["Tests pass", "Branch t3po/hello"], "Done."],
    ["heading marker", "Done.\n\n## HUD\nAll green", ["All green"], "Done."],
    ["text on the marker line", "Done.\nHUD: Tests pass, 3 files changed", ["Tests pass, 3 files changed"], "Done."],
    ["blank line after the marker", "Done.\n\nHUD:\n\nShipped", ["Shipped"], "Done."],
    ["fenced", "Done.\n\n```\nHUD:\nFixed the bug\nTests pass\n```", ["Fixed the bug", "Tests pass"], "Done."],
    ["fence after the marker", "Done.\n\nHUD:\n```\nFixed\n```", ["Fixed"], "Done."],
    ["numbered", "Ok.\nHUD:\n1. Merged\n2. CI green", ["Merged", "CI green"], "Ok."],
    ["markdown inside", "Ok.\nHUD:\nWrote `fib.py` in [web](t3-thread://x)", ["Wrote fib.py in web"], "Ok."],
    ["names with underscores kept, emphasis dropped", "Ok.\nHUD:\nAdded *two* tests to test_calc.py\n__pycache__ is _tracked_", ["Added two tests to test_calc.py", "__pycache__ is tracked"], "Ok."],
    ["non-ASCII folded", "Ok.\nHUD:\nTests ✅ — it’s done → ship", ["Tests ok - it's done -> ship"], "Ok."],
    [
      "a one-word first line, from a steered live demo thread",
      "stopped\n\nI didn't stop at step 3 as you asked. Steps 4 and 5 had already run when your message arrived.\n\nHUD:\nStopped after step 5\nSteps 1-5 ran, 6-8 skipped\nStep 3 stop missed, 4-5 ran",
      ["Stopped after step 5", "Steps 1-5 ran, 6-8 skipped", "Step 3 stop missed, 4-5 ran"],
      "stopped\n\nI didn't stop at step 3 as you asked. Steps 4 and 5 had already run when your message arrived.",
    ],
    ["the instruction quoted earlier", "You asked for a HUD: block.\nWork done.\n\nHUD:\nAll set", ["All set"], "You asked for a HUD: block.\nWork done."],
  ];
  for (const [name, reply, hud, body] of cases)
    test(name, () => expect(extractHud(reply)).toEqual({ hud, body }));

  test("text after the block stays in the body", () => {
    expect(extractHud("Intro.\n\nHUD:\nDone\n\nLet me know if you need more.")).toEqual({
      hud: ["Done"],
      body: "Intro.\n\nLet me know if you need more.",
    });
  });

  test("every line is returned, so a screen can tell an overlong block", () => {
    expect(extractHud("HUD:\na\nb\nc\nd\ne").hud).toEqual(["a", "b", "c", "d", "e"]);
  });

  test("no block gives null and the whole reply", () => {
    expect(extractHud("  Just an answer.  ")).toEqual({ hud: null, body: "Just an answer." });
  });

  test("a marker with nothing under it is not a block", () => {
    expect(extractHud("Done.\nHUD:\n")).toEqual({ hud: null, body: "Done.\nHUD:" });
  });
});

describe("an old NEXT block under the HUD block", () => {
  const shapes: [string, string][] = [
    ["right under the HUD lines", "Ok.\n\nHUD:\nDone\nNEXT:\nRetry on node 24\nSkip the bump"],
    ["after a blank line", "Ok.\n\nHUD:\nDone\n\nNEXT:\nMerge it"],
    ["bold marker, bullets and quotes", "Ok.\n\nHUD:\nDone\n**NEXT:**\n- \"Merge it\""],
    ["inside the HUD fence", "Ok.\n\n```\nHUD:\nDone\nNEXT:\nMerge it\n```"],
    ["in a fence of its own", "Ok.\n\n```\nHUD:\nDone\n```\n```\nNEXT:\nMerge it\n```"],
    ["a blank line after the marker", "Ok.\n\nHUD:\nDone\nNEXT:\n\nMerge it"],
    ["four options", "Ok.\n\nHUD:\nDone\nNEXT:\na\nb\nc\nd"],
    ["a placeholder", "Ok.\n\nHUD:\nDone\nNEXT:\nAdd the remote at <url>"],
  ];
  for (const [name, reply] of shapes)
    test(`${name}: dropped from the body, and the HUD lines stand`, () => expect(extractHud(reply)).toEqual({ hud: ["Done"], body: "Ok." }));

  test("text after the options stays in the body", () => {
    expect(extractHud("HUD:\nDone\nNEXT:\nMerge it\n\nLet me know.")).toEqual({ hud: ["Done"], body: "Let me know." });
  });

  test("a HUD line that starts with Next stays a HUD line", () => {
    expect(extractHud("HUD:\nPR #4 open\nNext: merge after review")).toEqual({ hud: ["PR #4 open", "Next: merge after review"], body: "" });
  });

  test("NEXT without a HUD block is no block", () => {
    expect(extractHud("Done.\nNEXT:\nMerge it")).toEqual({ hud: null, body: "Done.\nNEXT:\nMerge it" });
  });
});

test("withoutHudSuffix takes either old suffix off a message, and leaves the operator's own words alone", () => {
  for (const suffix of OLD_HUD_SUFFIXES) {
    expect(suffix).toMatch(/^[\x00-\x7f]*$/);
    expect(withoutHudSuffix(`fix the build${suffix}`)).toBe("fix the build");
  }
  expect(withoutHudSuffix("typed at the desk")).toBe("typed at the desk");
});

interface Sample { model: string; turn: number; status: string; reply: string }
const dir = join(import.meta.dir, "fixtures", "old-hud");
const samples: Sample[] = readdirSync(dir)
  .filter((f) => f.startsWith("hud-") && f.endsWith(".json"))
  .flatMap((f) => require(join(dir, f)) as Sample[])
  .filter((s) => s.status === "completed" && /^\s*\**HUD/im.test(s.reply));

describe("extractHud on replies collected from demo threads", () => {
  test("there are real replies from at least two models", () => {
    expect(new Set(samples.map((s) => s.model)).size).toBeGreaterThanOrEqual(2);
  });
  for (const [i, s] of samples.entries())
    test(`${s.model} #${i}`, () => {
      const { hud, body } = extractHud(s.reply);
      expect(hud?.length).toBeGreaterThan(0);
      for (const line of hud!) expect(line).toMatch(/^[\x20-\x7e]+$/);
      expect(body).not.toMatch(/^\s*\**HUD\**\s*:/im);
      expect(s.reply).toContain(body.split("\n")[0]!);
    });
});

describe("old NEXT blocks on replies collected from demo threads", () => {
  const withNext = samples.filter((s) => /^[\s*]*NEXT[\s*:]*$/im.test(s.reply));

  test("there are real replies with a NEXT block from four models", () => {
    expect(new Set(withNext.map((s) => s.model)).size).toBeGreaterThanOrEqual(4);
  });
  for (const [i, s] of withNext.entries())
    test(`${s.model} #${i}`, () => {
      const { hud, body } = extractHud(s.reply);
      expect(hud?.length).toBeGreaterThan(0);
      expect(hud!.some((l) => /^next\b/i.test(l))).toBe(false);
      expect(body).not.toMatch(/^[\s*]*NEXT[\s*:]*$/im);
    });
});
