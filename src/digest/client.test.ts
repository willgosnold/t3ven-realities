import { expect, test } from "bun:test";
import { digestWatcher, parseSse, readDigestSettings } from "./client.ts";
import type { Digest } from "./digest.ts";

test("parseSse keeps an event that is still arriving for the next chunk", () => {
  const first = parseSse('retry: 3000\n\nevent: digest\ndata: {"a":1}\n\nevent: dig');
  expect(first.events).toEqual([{ event: "digest", data: '{"a":1}' }]);
  expect(parseSse(first.rest + 'est\ndata: {"b":2}\n\n').events).toEqual([{ event: "digest", data: '{"b":2}' }]);
});

const d = (threadId: string, line: string): Digest => ({ threadId, runId: "r1", lines: [line], source: "model" });

/** A fake service: GET /v1/digest answers from `known`, and /v1/events streams what `push` sends. */
function fakeService(known: Digest[]) {
  const seen: { url: string; auth: string | null }[] = [];
  let push: (d: Digest) => void = () => {};
  const fetch = async (url: string, init?: RequestInit) => {
    seen.push({ url, auth: new Headers(init?.headers).get("authorization") });
    if (url.includes("/v1/digest?")) {
      const ids = new URL(url).searchParams.get("threads")!.split(",");
      return Response.json({ digests: known.filter((k) => ids.includes(k.threadId)) });
    }
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        push = (x) => c.enqueue(new TextEncoder().encode(`event: digest\ndata: ${JSON.stringify(x)}\n\n`));
      },
    });
    return new Response(body);
  };
  return { fetch, seen, push: (x: Digest) => push(x) };
}

const tick = () => new Promise((r) => setTimeout(r, 5));

test("a watch gets the digest the service has now and each new one, with the T3 token, until it stops", async () => {
  const svc = fakeService([d("a", "Rate limit added")]);
  const watcher = digestWatcher(() => ({ url: "https://bob/digest/", token: "tok" }), { fetch: svc.fetch });
  const got: string[] = [];
  const stop = watcher.watch("a", (x) => got.push(x.lines[0]!));
  await tick();
  svc.push(d("a", "Tests pass"));
  svc.push(d("b", "Not watched"));
  await tick();
  stop();
  svc.push(d("a", "After the stop"));
  await tick();
  expect(got).toEqual(["Rate limit added", "Tests pass"]);
  expect(svc.seen[0]).toEqual({ url: "https://bob/digest/v1/digest?threads=a", auth: "Bearer tok" });
});

test("with no endpoint, or a service that does not answer, a watch gets nothing and throws nothing", async () => {
  const none = digestWatcher(() => null);
  const down = digestWatcher(() => ({ url: "https://bob/digest", token: "t" }), { fetch: () => Promise.reject(new Error("unreachable")) });
  const got: Digest[] = [];
  none.watch("a", (x) => got.push(x))();
  const stop = down.watch("a", (x) => got.push(x));
  await tick();
  stop();
  expect(got).toEqual([]);
});

test("the digest's settings carry its effort beside its model; a service older than the setting has none", async () => {
  const endpoint = { url: "https://bob/digest", token: "tok" };
  const answer = (body: object) => async () => Response.json(body);
  expect(await readDigestSettings(endpoint, answer({ model: "sonnet", effort: "medium", models: [], efforts: [] }))).toEqual({ model: "sonnet", effort: "medium" });
  expect(await readDigestSettings(endpoint, answer({ model: "sonnet" }))).toEqual({ model: "sonnet" });
  expect(await readDigestSettings(endpoint, answer({ model: "sonnet", effort: "max" }))).toEqual({ model: "sonnet" });
});

test("machines: a thread's digest is read and streamed for its own machine, never another's with the same id", async () => {
  const known: Digest[] = [d("a", "On bob"), { ...d("a", "On the laptop"), machine: "env-laptop" }];
  const svc = fakeService([]);
  const fetch = async (url: string, init?: RequestInit) => {
    if (!url.includes("/v1/digest?")) return svc.fetch(url, init);
    svc.seen.push({ url, auth: null });
    const q = new URL(url).searchParams;
    const machine = q.get("machine") ?? "home";
    return Response.json({ digests: known.filter((k) => (k.machine ?? "home") === machine && q.get("threads")!.split(",").includes(k.threadId)) });
  };
  const watcher = digestWatcher(() => ({ url: "https://bob/digest", token: "tok" }), { fetch });
  const laptop: string[] = [];
  const home: string[] = [];
  const stops = [watcher.watch("a", (x) => laptop.push(x.lines[0]!), "env-laptop"), watcher.watch("a", (x) => home.push(x.lines[0]!))];
  await tick();
  svc.push({ ...d("a", "Laptop again"), machine: "env-laptop" });
  svc.push(d("a", "Bob again"));
  await tick();
  for (const stop of stops) stop();
  expect(laptop).toEqual(["On the laptop", "Laptop again"]);
  expect(home).toEqual(["On bob", "Bob again"]);
  expect([...new Set(svc.seen.map((s) => s.url).filter((u) => u.includes("/v1/digest?")))].sort()).toEqual(["https://bob/digest/v1/digest?threads=a", "https://bob/digest/v1/digest?threads=a&machine=env-laptop"]);
});
