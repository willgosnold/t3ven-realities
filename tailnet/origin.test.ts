import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { t3Log, t3Origin } from "./origin.ts";

const runtime = (origin: unknown) => {
  const dir = mkdtempSync(join(tmpdir(), "t3ven-origin-"));
  const file = join(dir, "server-runtime.json");
  writeFileSync(file, JSON.stringify({ version: 1, origin }));
  return file;
};

test("a service named a runtime file follows T3 to its new address, whatever VITE_T3_ORIGIN says", () => {
  const file = runtime("http://100.81.1.81:3773");
  const t3 = t3Origin({ T3_RUNTIME_FILE: file, VITE_T3_ORIGIN: "http://100.81.1.81:3773" });
  expect(t3.origin()).toBe("http://100.81.1.81:3773");
  writeFileSync(file, JSON.stringify({ version: 1, origin: "http://127.0.0.1:3773/" }));
  expect(t3.origin()).toBe("http://127.0.0.1:3773");
});

test("T3VEN_T3_ORIGIN pins a service to a T3 on another machine, over a runtime file", () => {
  const t3 = t3Origin({ T3VEN_T3_ORIGIN: "https://laptop.example", T3_RUNTIME_FILE: runtime("http://127.0.0.1:3773") });
  expect(t3.origin()).toBe("https://laptop.example");
});

test("VITE_T3_ORIGIN pins a dev checkout or a journey's fake T3 when no runtime file is named", () => {
  expect(t3Origin({ VITE_T3_ORIGIN: "http://127.0.0.1:4999/" }).origin()).toBe("http://127.0.0.1:4999");
});

test("with no address to try, the reason names the file and what is wrong with it", () => {
  const file = runtime(null);
  expect(() => t3Origin({ T3_RUNTIME_FILE: file }).origin()).toThrow(`T3's runtime file ${file} names no origin`);
  writeFileSync(file, "{");
  expect(() => t3Origin({ T3_RUNTIME_FILE: file }).origin()).toThrow("is not JSON");
  rmSync(file);
  expect(() => t3Origin({ T3_RUNTIME_FILE: file }).origin()).toThrow(`T3's runtime file ${file} is missing: is T3 running?`);
});

test("the log says lost, found and each new reason once, however many attempts fail between them", () => {
  const lines: string[] = [];
  const log = t3Log((l) => lines.push(l));
  log.onStatus("connecting");
  log.onStatus("live");
  log.onStatus("offline");
  log.onProblem({ kind: "unreachable", detail: "http://100.81.1.81:3773: ECONNREFUSED" });
  for (let i = 0; i < 5; i++) log.onStatus(i % 2 ? "offline" : "connecting");
  log.onProblem(null);
  log.onStatus("live");
  expect(lines).toEqual(["t3: live", "t3: lost", "t3: cannot connect, unreachable: http://100.81.1.81:3773: ECONNREFUSED", "t3: live"]);
});
