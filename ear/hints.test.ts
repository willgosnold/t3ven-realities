import { expect, test } from "bun:test";
import { asWords, correctWithHints as snap, near } from "./hints.ts";
import type { Word } from "../src/voice/lexicon.ts";

const correctWithHints = (text: string, hints: readonly string[] | readonly Word[]) => snap(text, hints.map((h) => (typeof h === "string" ? asWords([h])[0]! : h)));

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

test("files, branches and identifiers snap from how they are said", () => {
  const hints = ["earClient.ts", "vite.config.ts", "feat/ear2", "MAX_HINTS", "correctWithHints", "EAR.md"];
  expect(correctWithHints("Open ear client dot ts and check how it reconnects.", hints)).toBe("Open earClient.ts and check how it reconnects.");
  expect(correctWithHints("Add the ear origin to Vite.config.ts.", hints)).toBe("Add the ear origin to vite.config.ts.");
  expect(correctWithHints("Rebase feat slash ear two onto main.", hints)).toBe("Rebase feat/ear2 onto main.");
  expect(correctWithHints("Raise max hints to 300.", hints)).toBe("Raise MAX_HINTS to 300.");
  expect(correctWithHints("Rename correct with hints.", hints)).toBe("Rename correctWithHints.");
  expect(correctWithHints("Put it in docs slash ear dot MD.", hints)).toBe("Put it in docs slash EAR.md.");
});

test("a file hint needs its extension heard, so plain words that sound alike stay", () => {
  const hints = ["open.ts", "state.ts", "page.ts", "main.ts"];
  const text = "It opens the page, saves the state and the mains stay on.";
  expect(correctWithHints(text, hints)).toBe(text);
});

test("a file name the recognizer wrote with a dot may have its extension one letter off", () => {
  expect(correctWithHints("Look at open.tes where the hints are built.", ["open.ts"])).toBe("Look at open.ts where the hints are built.");
  expect(correctWithHints("It opens the tests.", ["open.ts"])).toBe("It opens the tests.");
});

test("a short word is never made of everyday words run together", () => {
  expect(correctWithHints("We went in so far that it broke.", ["Inso"])).toBe("We went in so far that it broke.");
  expect(correctWithHints("Ask inso about it.", ["Inso"])).toBe("Ask Inso about it.");
});

test("an alias snaps exactly, and only exactly", () => {
  const words = [{ term: "Xiomara", aliases: ["CEO Mara"] }];
  expect(snap("Ask CEO Mara to check it.", words)).toBe("Ask Xiomara to check it.");
  expect(snap("Ask the CEO, Maria, to check it.", words)).toBe("Ask the CEO, Maria, to check it.");
});

test("near finds the lexicon words that sound close to a take, and only those", () => {
  const words = [{ term: "Grafana", aliases: [] }, { term: "kubelet", aliases: [] }];
  expect(near("add a graffana panel", words).map((w) => w.term)).toEqual(["Grafana"]);
});
