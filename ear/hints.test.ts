import { expect, test } from "bun:test";
import { correctWithHints } from "./hints.ts";

const HINTS = ["T-3PO", "t3ven-realities", "worktree", "sherpa-onnx", "Qwen", "Ear Lab"];

test("snaps split, spelled-out and misspelled names to the hint's spelling", () => {
  expect(correctWithHints("Tell T three PO to start a work tree in T3 Ven Realities.", HINTS)).toBe(
    "Tell T-3PO to start a worktree in t3ven-realities.",
  );
  expect(correctWithHints("steer the sherpa onyx thread", HINTS)).toBe("steer the sherpa-onnx thread");
  expect(correctWithHints("send it to the ear lab thread", HINTS)).toBe("send it to the Ear Lab thread");
});

test("leaves ordinary words alone, even one edit away from a short hint", () => {
  const text = "when the tests pass, merge the work and lab results";
  expect(correctWithHints(text, HINTS)).toBe(text);
});

test("without hints the text is unchanged", () => {
  expect(correctWithHints("Tell T three PO to go.", [])).toBe("Tell T three PO to go.");
});
