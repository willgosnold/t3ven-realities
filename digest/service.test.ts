import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startFakeT3, type FakeT3 } from "../scripts/fake-t3.ts";
import type { Digest } from "../src/digest/digest.ts";
import { stubSummarize, type Summarize } from "./model.ts";
import { startDigest, type DigestService } from "./service.ts";

let fake: FakeT3;
let svc: DigestService;
const settingsFile = join(mkdtempSync(join(tmpdir(), "digest-")), "digest.json");
const asked: string[] = [];
const summarize: Summarize = async (turn, model) => {
  asked.push(`${model}: ${turn.request}`);
  if (turn.request?.startsWith("Bump node")) return "- Install failed\n- node 24"; // breaks the contract
  return stubSummarize(turn, model);
};

const get = (path: string, token = "fake", init: RequestInit = {}) =>
  fetch(svc.url + path, { ...init, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" } });
const digests = async (ids: string) => ((await (await get(`/v1/digest?threads=${ids}`)).json()) as { digests: Digest[] }).digests;

async function until<T>(check: () => Promise<T | null | undefined | false>, ms = 5000): Promise<T> {
  for (const end = Date.now() + ms; ; await Bun.sleep(25)) {
    const v = await check();
    if (v) return v;
    if (Date.now() > end) throw new Error("never happened");
  }
}

beforeAll(async () => {
  // Turns that ended over a day ago get no call, so the fake's clock starts now.
  fake = startFakeT3("all", { speed: 0.02, epoch: Date.now() - 60_000 });
  await fake.ready;
  svc = startDigest({ t3: { origin: fake.origin, token: "fake" }, only: "", summarize, settingsFile, defaultModel: "haiku", trust: { login: "op@github", origins: [] }, log: () => {} });
  await until(async () => svc.status().t3 === "live" && svc.status().digests >= 3);
});
afterAll(() => {
  svc?.stop();
  fake?.stop();
});

test("serves digests only to a token T3 says can read threads", async () => {
  expect((await fetch(svc.url + "/v1/digest?threads=fake-next-done")).status).toBe(401);
  expect((await get("/v1/digest?threads=fake-next-done", "refused")).status).toBe(401);
  expect((await get("/v1/digest?threads=fake-next-done")).status).toBe(200);
  expect((await fetch(svc.url + "/v1/status")).status).toBe(200);
});

test("serves the operator over the tailnet with no token, never someone else, and never Funnel", async () => {
  const as = (headers: Record<string, string>, path = "/v1/digest?threads=fake-next-done") => fetch(svc.url + path, { headers }).then((r) => r.status);
  expect(await as({ "tailscale-user-login": "op@github" })).toBe(200);
  expect(await as({ "tailscale-user-login": "friend@github" })).toBe(401);
  expect(await as({ "tailscale-user-login": "op@github", origin: "https://evil.example" })).toBe(401);
  expect(await as({ "tailscale-funnel-request": "?1", authorization: "Bearer fake" })).toBe(403);
  expect(await as({ "tailscale-funnel-request": "?1" }, "/v1/status")).toBe(403);
});

test("a long finished reply gets one model call; an old block and a reply that fits need none", async () => {
  const [done] = await until(() => digests("fake-next-done").then((d) => d.length && d));
  expect(done).toMatchObject({ threadId: "fake-next-done", source: "model", lines: ["Rate limit added to the public API", "Each token gets 100 requests a minute", "Four new tests pass"] });
  const [old] = await until(() => digests("fake-finished").then((d) => d.length && d));
  expect(old).toMatchObject({ source: "block", lines: ["redirect loop fixed.", "The callback kept the old state param.", "12 auth tests pass.", "Ready for review."] });
  expect(asked.some((a) => a.includes("oauth"))).toBe(false);
});

test("a model reply that breaks the contract is no digest, and is counted", async () => {
  await until(async () => svc.status().rejected >= 1);
  expect(await digests("fake-next-failed")).toEqual([]);
});

test("asking and approval cards, and working threads, get no digest and no call", async () => {
  expect(await digests("fake-question,fake-approval,fake-streaming,fake-working")).toEqual([]);
  expect(asked.filter((a) => /: (Plan the billing|Run the staging|Refactor|Rotate)/.test(a))).toEqual([]);
  expect(asked).toContain("haiku: Tidy the billing migrations.");
});

test("the stream sends what it has, then each new digest", async () => {
  const res = await get("/v1/events");
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let text = "";
  while (!text.includes("fake-next-done")) text += (await reader.read()).value;
  await reader.cancel();
  expect(text).toContain("event: digest");
});

test("the effort is a setting beside the model, kept in the same private file", async () => {
  expect(await (await get("/v1/settings")).json()).toMatchObject({ model: "haiku", effort: "low", efforts: ["low", "medium", "high"] });
  const res = await get("/v1/settings", "fake", { method: "PUT", body: JSON.stringify({ effort: "high" }) });
  expect(await res.json()).toMatchObject({ model: "haiku", effort: "high" });
  expect(JSON.parse(readFileSync(settingsFile, "utf8"))).toEqual({ model: "haiku", effort: "high" });
  expect(svc.status()).toMatchObject({ model: "haiku", effort: "high" });
  expect((await get("/v1/settings", "fake", { method: "PUT", body: JSON.stringify({ effort: "max" }) })).status).toBe(400);
});

test("Off stops the calls and keeps the free digests; the choice is kept in a private file", async () => {
  const res = await get("/v1/settings", "fake", { method: "PUT", body: JSON.stringify({ model: "off" }) });
  expect(await res.json()).toMatchObject({ model: "off" });
  expect(JSON.parse(readFileSync(settingsFile, "utf8"))).toEqual({ model: "off", effort: "high" });
  expect(statSync(settingsFile).mode & 0o777).toBe(0o600);
  expect((await get("/v1/settings", "fake", { method: "PUT", body: JSON.stringify({ model: "gpt" }) })).status).toBe(400);
  expect(svc.status().model).toBe("off");
});

test("a restart serves the digests written before it with no model call, from a private file that drops a day-old one", async () => {
  const dir = mkdtempSync(join(tmpdir(), "digest-restart-"));
  const files = { settingsFile: join(dir, "digest.json"), digestsFile: join(dir, "digests.json") };
  const t3 = startFakeT3("all", { speed: 0.02, epoch: Date.now() - 60_000 });
  await t3.ready;
  const written: Record<string, string[]> = { first: [], second: [] };
  const start = (run: "first" | "second") =>
    startDigest({ t3: { origin: t3.origin, token: "fake" }, only: "", summarize: stubSummarize, ...files, defaultModel: "haiku", log: (e) => {
      const { event, threadId, source } = e as { event?: string; threadId?: string; source?: string };
      if (event === "digest" && source === "model") written[run]!.push(threadId!);
    } });
  const first = start("first");
  await until(async () => first.status().digests >= 3 && first.status().running === 0 && first.status().queued === 0);
  first.stop();
  expect(written.first).toContain("fake-next-done");
  expect(statSync(files.digestsFile).mode & 0o777).toBe(0o600);

  // One digest from two days ago, for a thread still in the shell: too old to keep.
  const kept = JSON.parse(readFileSync(files.digestsFile, "utf8")) as { digests: (Digest & { at: number })[] };
  kept.digests.push({ threadId: "fake-working" as Digest["threadId"], runId: "old-run" as Digest["runId"], lines: ["Old"], source: "model", at: Date.now() - 2 * 86_400_000 });
  writeFileSync(files.digestsFile, JSON.stringify(kept));

  const second = start("second");
  await until(async () => second.status().t3 === "live");
  await Bun.sleep(500);
  // Turns that finished since need their call; none digested before the restart does.
  expect(written.second.filter((id) => written.first.includes(id))).toEqual([]);
  const served = (await (await fetch(`${second.url}/v1/digest?threads=fake-next-done,fake-working`, { headers: { authorization: "Bearer fake" } })).json()) as { digests: Digest[] };
  expect(served.digests.map((d) => d.threadId)).toEqual(["fake-next-done"]);
  second.stop();
  t3.stop();
});

test("machines: a turn on a linked machine is digested on a read-only session there and served for that machine only", async () => {
  const laptop = startFakeT3("laptop", { speed: 0.02, epoch: Date.now() - 60_000, machine: "elitebook" });
  await laptop.ready;
  const dir = mkdtempSync(join(tmpdir(), "digest-machines-"));
  const hub = {
    list: async () => [{ id: "env-laptop", label: "elitebook", urls: [laptop.origin], lastReachedAt: null }],
    pair: async () => ({ type: "credential" as const, urls: [laptop.origin], credential: "FAKE-LINK" }),
  };
  const two = startDigest({ t3: { origin: fake.origin, token: "fake" }, machines: { hub, file: join(dir, "digest-machines.json") }, only: "", summarize, settingsFile: join(dir, "digest.json"), defaultModel: "haiku", trust: { login: "op@github", origins: [] }, log: () => {} });
  try {
    const on = (machine?: string) =>
      fetch(`${two.url}/v1/digest?threads=elitebook-fake-bench${machine ? `&machine=${machine}` : ""}`, { headers: { authorization: "Bearer fake" } }).then((r) => r.json() as Promise<{ digests: Digest[] }>);
    const got = await until(async () => (await on("env-laptop")).digests[0]);
    expect(got).toMatchObject({ threadId: "elitebook-fake-bench", machine: "env-laptop", source: "model", lines: ["The new kernel is 4% faster than the old", "No test regressed in the 212 that ran", "The raw numbers are in bench/results.md"] });
    expect((await on()).digests).toEqual([]);
    expect(two.status().machines).toBe(1);
    const kept = JSON.parse(JSON.parse(readFileSync(join(dir, "digest-machines.json"), "utf8"))["t3ven.machines.v1"]) as Record<string, { token: string }>;
    expect(kept["env-laptop"]!.token).toBe("fake-read");
    expect(statSync(join(dir, "digest-machines.json")).mode & 0o777).toBe(0o600);
  } finally {
    two.stop();
    laptop.stop();
  }
});
