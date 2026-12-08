import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// T-3PO is built on the T3 client, so the client may never import T-3PO back.
test("src/t3 imports nothing from src/t3po", () => {
  const dir = import.meta.dir;
  const offenders = readdirSync(dir)
    .filter((f) => f.endsWith(".ts"))
    .filter((f) => /from "\.\.\/t3po\//.test(readFileSync(join(dir, f), "utf8")));
  expect(offenders).toEqual([]);
});
