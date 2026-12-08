import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { HUD_SUFFIX, extractHud, withHudSuffix, withoutHudSuffix } from "./hud.ts";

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

test("withHudSuffix appends the suffix once to the spoken text, and withoutHudSuffix takes it off", () => {
  expect(withHudSuffix("fix the build  ")).toBe(`fix the build${HUD_SUFFIX}`);
  expect(HUD_SUFFIX).toMatch(/^[\x00-\x7f]*$/);
  expect(withoutHudSuffix(withHudSuffix("fix the build"))).toBe("fix the build");
  expect(withoutHudSuffix("typed at the desk")).toBe("typed at the desk");
});

interface Sample { model: string; turn: number; status: string; reply: string }
const dir = join(import.meta.dir, "fixtures");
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
