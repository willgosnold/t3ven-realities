import { expect, test } from "bun:test";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { claudeSummarize } from "./model.ts";

test("each digest call runs the CLI at the effort the operator set", async () => {
  const dir = mkdtempSync(join(tmpdir(), "digest-cli-"));
  const bin = join(dir, "claude");
  // A stand-in CLI that answers with the value it was given after --effort.
  writeFileSync(bin, `#!/usr/bin/env bash\nwhile [ "$1" != "--effort" ]; do shift; done\nprintf '{"result":"%s"}' "$2"\n`);
  chmodSync(bin, 0o755);
  const summarize = claudeSummarize(bin, join(dir, "cwd"));
  const turn = { request: "Fix it", status: "completed" as const, reply: "Fixed." };
  expect(await summarize(turn, "haiku", "high")).toBe("high");
  expect(await summarize(turn, "haiku", "low")).toBe("low");
});
