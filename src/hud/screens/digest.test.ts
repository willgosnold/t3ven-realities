// A digest replaces a card's first lines when it comes, and leads the thread's reply. Nothing waits on it.
import { expect, test } from "bun:test";
import { digestLines, type Digest } from "../../digest/digest.ts";
import type { ThreadShell } from "../../t3/types.ts";
import { update, view } from "../loop.ts";
import type { Msg } from "../state.ts";
import { finished, live, openFromNow, readOf, run, textOf } from "./fixtures.ts";

const REPLY = "I put a token bucket in front of every public route in src/limit.ts, keyed by the API token, so each token gets 100 requests a minute before the API answers 429 with a Retry-After header. Four new tests cover the limit and the refill.";
const t = finished("a", { latestRunId: "r1" });
const read = (x: ThreadShell): Msg => ({ type: "t3.read", threadId: x.id, stop: x.updatedAt, feed: readOf(x, REPLY) });
const digest = (over: Partial<Digest> = {}): Msg => ({ type: "digest", digest: { threadId: "a", runId: "r1", lines: ["Rate limit added", "100 a minute per token", "4 new tests pass"], source: "model", ...over } });

test("a card shows the reply's first lines at once, and the digest's lines when it comes", () => {
  const before = run(live([t]), read(t)).state;
  expect(textOf(view(before))).toContain("I put a token bucket");
  const after = run(before, digest()).state;
  expect(textOf(view(after))).toContain("Rate limit added\n100 a minute per token\n4 new tests pass");
  expect(textOf(view(after))).not.toContain("token bucket");
});

test("a digest of an older run, or one that only repeats a reply that fits, changes nothing", () => {
  const before = run(live([t]), read(t)).state;
  expect(textOf(view(run(before, digest({ runId: "r0" })).state))).toBe(textOf(view(before)));
  expect(textOf(view(run(before, digest({ source: "fits" })).state))).toBe(textOf(view(before)));
});

test("Now and the thread screen want the card's digest, and the thread leads its reply with it", () => {
  const now = run(live([t]), read(t)).state;
  expect(update(now, { type: "clock", now: now.now + 1 }).state.issued.has(JSON.stringify({ type: "digest.watch", threadId: "a", machine: "home" }))).toBe(true);
  const opened = run(now, digest(), ...openFromNow(now, "a")).state;
  expect(opened.issued.has(JSON.stringify({ type: "digest.watch", threadId: "a", machine: "home" }))).toBe(true);
  const text = textOf(view(opened));
  expect(text.indexOf("Rate limit added")).toBeLessThan(text.indexOf("I put a token bucket"));
});

test("machines: a digest of the same thread id on another machine never leads the card", () => {
  const t = { ...finished("a", { latestRunId: "r1" }), machine: { id: "env-laptop", label: "elitebook" } };
  const lines = ["Rate limit added"];
  expect(digestLines(t, { threadId: "a", runId: "r1", lines, source: "model" })).toBeNull();
  expect(digestLines(t, { threadId: "a", machine: "env-laptop", runId: "r1", lines, source: "model" })).toEqual(lines);
});
