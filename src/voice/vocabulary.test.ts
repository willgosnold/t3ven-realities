import { expect, test } from "bun:test";
import { MAX_HINTS } from "./protocol.ts";
import { vocabulary } from "./vocabulary.ts";

test("names come first, then branches, then files and identifiers the threads touched", () => {
  const v = vocabulary({
    names: ["T-3PO", "t3ven-realities", "Fix OAuth redirect"],
    branches: ["feat/ear2", "main"],
    activity: ["Run: bun test src/voice/earClient.test.ts", "Edit src/voice/earClient.ts", "Search: MAX_HINTS", "Edit vite.config.ts", "Edit src/voice/earClient.ts"],
  });
  expect(v.slice(0, 4)).toEqual(["T-3PO", "t3ven-realities", "Fix OAuth redirect", "feat/ear2"]);
  expect(v[4]).toBe("earClient.ts"); // touched most
  expect(v).toEqual(expect.arrayContaining(["earClient.test.ts", "MAX_HINTS", "vite.config.ts"]));
});

test("plain words never become hints, so they cannot be snapped to", () => {
  const v = vocabulary({ names: [], branches: ["main", "develop"], activity: ["Run: git rebase origin main", "You: also add a test for the zero tax case", "Compacting context"] });
  expect(v).toEqual([]);
});

test("the operator's own names and code words are kept, a sentence's first word is not", () => {
  const v = vocabulary({ names: [], branches: [], activity: ["You: tell Jarvis to use Moonshine for partials", "Then correctWithHints reads silenceMs from EngineOptions."] });
  expect(v).toEqual(expect.arrayContaining(["Jarvis", "Moonshine", "correctWithHints", "silenceMs", "EngineOptions"]));
  expect(v).not.toContain("Then");
});

test("commit hashes, flags and URLs are skipped, and the list is capped", () => {
  const v = vocabulary({ names: [], branches: [], activity: ["Run: git show 4a1ecf1d --stat https://example.com/a/b.html"] });
  expect(v).toEqual([]);
  const many = vocabulary({ names: Array.from({ length: 300 }, (_, i) => `name${i}`), branches: [], activity: [] });
  expect(many).toHaveLength(MAX_HINTS);
});
