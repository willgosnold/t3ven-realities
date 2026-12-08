import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stubSummarize } from "../digest/model.ts";
import { startDigest, type DigestService } from "../digest/service.ts";
import { startFakeT3, type FakeT3 } from "../scripts/fake-t3.ts";
import type { CardKind, Deck } from "./deck.ts";
import { startGateway, type Gateway } from "./gateway.ts";

const SECRET = "test-secret";
let fake: FakeT3;
let gw: Gateway;
let digest: DigestService;
let t3poId = "";
const wakeFile = join(mkdtempSync(join(tmpdir(), "gw-wake-")), "wake.json");

const call = (path: string, init: RequestInit & { json?: unknown } = {}, secret = SECRET) =>
  fetch(gw.url + path, {
    ...init,
    headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
    body: init.json === undefined ? undefined : JSON.stringify(init.json),
  });
const post = async (path: string, json: unknown = {}) => {
  const res = await call(path, { method: "POST", json });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};

async function until(check: (deck: Deck) => boolean, ms = 5000): Promise<Deck> {
  const end = Date.now() + ms;
  for (;;) {
    const deck = gw.deck();
    if (check(deck)) return deck;
    if (Date.now() > end) throw new Error(`deck never matched: ${JSON.stringify(deck)}`);
    await Bun.sleep(25);
  }
}
const card = (deck: Deck, id: string) => deck.cards.find((c) => c.id === id);

beforeAll(async () => {
  fake = startFakeT3("all", { speed: 0.02, epoch: Date.now() - 60_000 });
  await fake.ready;
  const settingsFile = join(mkdtempSync(join(tmpdir(), "gw-digest-")), "digest.json");
  digest = startDigest({ t3: { origin: fake.origin, token: "fake" }, only: "", summarize: stubSummarize, settingsFile, defaultModel: "haiku", log: () => {} });
  gw = startGateway({ t3: { origin: fake.origin, token: "fake" }, secret: SECRET, trust: { login: "op@github", origins: [] }, only: "", t3poName: "T-3PO", digest: { url: digest.url, token: "fake" }, wakeFile, log: () => {} });
  await until((d) => d.cards.length >= 6 && d.cards.some((c) => c.suggestion) && card(d, "fake-next-done")?.lines[0] === "Rate limit added to the public API");
});
afterAll(() => {
  gw?.stop();
  digest?.stop();
  fake?.stop();
});

describe("gateway", () => {
  test("turns away a request without the secret", async () => {
    expect((await call("/v1/deck", {}, "wrong")).status).toBe(401);
    expect((await fetch(gw.url + "/v1/deck")).status).toBe(401);
  });

  test("lets the operator in over the tailnet with no secret, and no one else", async () => {
    const as = (headers: Record<string, string>) => fetch(gw.url + "/v1/deck", { headers }).then((r) => r.status);
    expect(await as({ "tailscale-user-login": "op@github" })).toBe(200);
    expect(await as({ "tailscale-user-login": "friend@github" })).toBe(401);
    expect(await as({ "tailscale-user-login": "op@github", origin: "https://evil.example" })).toBe(401);
    expect(await as({ "tailscale-funnel-request": "?1", authorization: `Bearer ${SECRET}` })).toBe(401);
  });

  test("serves the deck in the glasses' order with each card's outcome", async () => {
    const res = await call("/v1/deck");
    const deck = (await res.json()) as Deck;
    expect(deck.version).toBe(1);
    expect(deck.t3).toBe("live");
    expect(deck.working).toBeGreaterThanOrEqual(1);
    const order: CardKind[] = ["asking", "approval", "failed", "finished", "seen"];
    const ranks = deck.cards.map((c) => order.indexOf(c.kind));
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    expect(new Set(deck.cards.map((c) => c.kind))).toEqual(new Set(order));
    expect(card(deck, "fake-question")).toMatchObject({
      project: "web",
      title: "which migration first",
      glyph: "?",
      lines: ["Squash the two billing migrations into one, or keep them separate?", "- Squash", "- Keep separate"],
    });
    expect(card(deck, "fake-approval")?.lines).toEqual(["Waiting for an approval: pnpm db:migrate --env staging"]);
    expect(card(deck, "fake-failure")?.lines[0]).toStartWith("Failed: pnpm install failed");
    expect(card(deck, "fake-finished")?.lines).toEqual([
      "redirect loop fixed.",
      "The callback kept the old state param.",
      "12 auth tests pass.",
      "Ready for review.",
    ]);
    expect(card(deck, "fake-suggest")?.suggestion).toBe("commit this");
    expect(card(deck, "fake-finished")?.suggestion).toBeNull();
    expect(card(deck, "fake-next-done")?.lines).toEqual(["Rate limit added to the public API", "Each token gets 100 requests a minute", "Four new tests pass"]);
    expect(card(deck, "fake-next-failed")?.lines.slice(0, 2)).toEqual(["Failed: pnpm install failed: engine node>=24 not satisfied", "Install failed on node 24"]);
    expect(Object.keys(card(deck, "fake-next-done")!)).not.toContain("options");
  });

  test("with the digest service unreachable, a card keeps its reply's first lines", async () => {
    const lone = startGateway({ t3: { origin: fake.origin, token: "fake" }, secret: SECRET, only: "", t3poName: "T-3PO", digest: { url: "http://127.0.0.1:9", token: "fake" }, log: () => {} });
    try {
      for (const end = Date.now() + 5000; !card(lone.deck(), "fake-next-done") && Date.now() < end; ) await Bun.sleep(25);
      const lines = card(lone.deck(), "fake-next-done")?.lines ?? [];
      expect(lines[0]).toStartWith("Rate limit added to the public API. Each token gets 100 requests a minute.");
      expect(lines[1]).toStartWith("The bucket lives in src/limit.ts");
    } finally {
      lone.stop();
    }
  });

  test("streams a deck event at once and another when a card is settled", async () => {
    const res = await call("/v1/events");
    expect(res.headers.get("content-type")).toBe("text/event-stream");
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    const next = async (): Promise<Deck> => {
      for (;;) {
        const end = buffer.indexOf("\n\n");
        if (end >= 0) {
          const block = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          const data = /^event: deck\ndata: (.*)$/m.exec(block);
          if (data) return JSON.parse(data[1]!) as Deck;
          continue;
        }
        const { value, done } = await reader.read();
        if (done) throw new Error("stream ended");
        buffer += decoder.decode(value);
      }
    };
    expect(card(await next(), "fake-seen")).toBeDefined();
    expect(await post("/v1/threads/fake-seen/settle")).toEqual({ status: 200, body: { threadId: "fake-seen", result: "settled" } });
    let deck = await next();
    while (card(deck, "fake-seen")) deck = await next();
    expect(card(deck, "fake-seen")).toBeUndefined();
    await reader.cancel();
  });

  test("says words to a finished thread, which starts a turn and leaves the deck", async () => {
    const { status, body } = await post("/v1/threads/fake-finished/say", { text: "add a test for the retry" });
    expect(status).toBe(200);
    expect(body.result).toBe("started");
    await until((d) => !card(d, "fake-finished"));
    // The words reach the thread as said, with nothing added.
    const items = ((await (await fetch(`${fake.origin}/api/orchestration/threads/fake-finished/transcript`)).json()) as { items: { item: { type: string; text?: string } }[] }).items;
    expect(items.filter((i) => i.item.type === "user_message").at(-1)?.item.text).toBe("add a test for the retry");
  });

  test("answers a question with the option the words name", async () => {
    const wrong = await post("/v1/threads/fake-failure/answer", { text: "squash" });
    expect(wrong.status).toBe(409);
    expect((await post("/v1/threads/fake-question/answer", { text: "Squash." })).body.result).toBe("answered");
    await until((d) => !card(d, "fake-question"));
  });

  test("snoozes a card off the deck", async () => {
    const { body } = await post("/v1/threads/fake-failure/snooze", { hours: 3 });
    expect(body.result).toBe("snoozed");
    expect(Date.parse(String(body.until)) - Date.now()).toBeGreaterThan(2.9 * 3_600_000);
    await until((d) => !card(d, "fake-failure"));
  });

  test("makes T-3PO on first use and sends it the words", async () => {
    const first = await post("/v1/t3po/say", { text: "what is a rebase?" });
    expect(first.status).toBe(200);
    expect(first.body.created).toBe(true);
    // A T-3PO made just now reads its instructions first, so the words wait for that turn, as the glasses send them.
    expect(first.body.result).toBe("queued");
    const again = await post("/v1/t3po/say", { text: "and a merge?" });
    expect(again.body).toMatchObject({ created: false, threadId: first.body.threadId });
    t3poId = String(first.body.threadId);
  });

  test("rejects empty words and unknown routes", async () => {
    expect((await post("/v1/threads/fake-suggest/say", { text: "  " })).status).toBe(400);
    expect((await post("/v1/threads/fake-suggest/launch", { text: "x" })).status).toBe(404);
  });

  test("routes under a mount path, as Tailscale Serve may leave it", async () => {
    expect((await call("/t3po/v1/deck")).status).toBe(200);
  });
});

describe("the door: dictated text from anything on the tailnet", () => {
  const lastToT3po = async () => {
    const body = (await (await fetch(`${fake.origin}/api/orchestration/threads/${t3poId}/transcript`)).json()) as { items: { item: { type: string; text?: string } }[] };
    return body.items.filter((i) => i.item.type === "user_message").at(-1)?.item.text;
  };

  test("serves the wake phrases, defaults first", async () => {
    expect(await (await call("/v1/wake")).json()).toEqual({ phrases: ["Hey T-3PO", "T-3PO"] });
  });

  test("an addressed sentence goes to T-3PO without its phrase, and the answer says what was sent", async () => {
    const { status, body } = await post("/v1/say", { text: "Hey T-3PO, what is running?" });
    expect(status).toBe(200);
    expect(body).toEqual({ routed: "t3po", text: "what is running?", sent: true });
    expect(await lastToT3po()).toBe("what is running?");
  });

  test("a sentence with no address sends nothing and comes back untouched", async () => {
    await until((d) => !!card(d, t3poId));
    const before = await lastToT3po();
    expect((await post("/v1/say", { text: "Tell T-3PO to stop. " })).body).toEqual({ routed: "none", text: "Tell T-3PO to stop. ", sent: false });
    expect((await post("/v1/say", { text: "Dear Sam, the build is green." })).body).toMatchObject({ routed: "none", sent: false });
    await Bun.sleep(300);
    expect(await lastToT3po()).toBe(before);
  });

  test("a shell tool may send the words as plain text", async () => {
    const res = await fetch(gw.url + "/v1/say", { method: "POST", headers: { authorization: `Bearer ${SECRET}`, "content-type": "text/plain" }, body: 'He said "hi" \\ ok\n' });
    expect(await res.json()).toEqual({ routed: "none", text: 'He said "hi" \\ ok\n', sent: false });
  });

  test("a bare address is addressed but sends nothing: the door cannot open a take", async () => {
    expect((await post("/v1/say", { text: "Hey T-3PO." })).body).toEqual({ routed: "t3po", text: "", sent: false });
  });

  test("the phone edits the phrases, which then route, and they survive a restart", async () => {
    const put = await call("/v1/wake", { method: "PUT", json: { phrases: ["Hey Jarvis", " T-3PO "] } });
    expect(await put.json()).toEqual({ phrases: ["Hey Jarvis", "T-3PO"] });
    expect((await post("/v1/say", { text: "Hey Jarvis, what is running?" })).body).toMatchObject({ routed: "t3po", sent: true });
    const bad = await call("/v1/wake", { method: "PUT", json: { phrases: ["Hey"] } });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: '"Hey" names no one: add a name after it.' });
    const again = startGateway({ t3: { origin: fake.origin, token: "fake" }, secret: SECRET, only: "", t3poName: "T-3PO", wakeFile, log: () => {} });
    try {
      expect(await (await fetch(again.url + "/v1/wake", { headers: { authorization: `Bearer ${SECRET}` } })).json()).toEqual({ phrases: ["Hey Jarvis", "T-3PO"] });
    } finally {
      again.stop();
    }
    await call("/v1/wake", { method: "PUT", json: { phrases: ["Hey T-3PO", "T-3PO"] } });
  });

  test("Undo after a send through the door takes back what T-3PO launched, through T-3PO's own Undo", async () => {
    // T-3PO idle, so the words start a turn rather than steer the last one.
    await until((d) => !!card(d, t3poId));
    expect((await post("/v1/say", { text: "T-3PO start a new thread to fix the oauth redirect" })).body).toMatchObject({ routed: "t3po", sent: true });
    let undone: unknown[] = [];
    for (const end = Date.now() + 5000; !undone.length && Date.now() < end; await Bun.sleep(50)) {
      undone = ((await post("/v1/t3po/undo")).body.undone as unknown[]) ?? [];
    }
    expect(undone).toEqual([expect.objectContaining({ title: "fix the oauth redirect" })]);
    expect((await post("/v1/t3po/undo")).body).toEqual({ undone: [] });
  }, 15_000);

  test("a browser page may ask: the preflight is answered", async () => {
    const res = await fetch(gw.url + "/t3po/v1/wake", { method: "OPTIONS" });
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-methods")).toContain("PUT");
  });

  test("words with no secret off the tailnet are turned away", async () => {
    expect((await fetch(gw.url + "/v1/say", { method: "POST", body: JSON.stringify({ text: "Hey T-3PO, go" }) })).status).toBe(401);
  });
});

describe("gateway fence", () => {
  test("a dev gateway neither shows nor touches threads outside its tag", async () => {
    const fenced = startGateway({ t3: { origin: fake.origin, token: "fake" }, secret: SECRET, only: "t3ven demo x", t3poName: "t3ven demo x: T-3PO", log: () => {} });
    try {
      const end = Date.now() + 3000;
      while (fenced.deck().t3 !== "live" && Date.now() < end) await Bun.sleep(25);
      await Bun.sleep(200);
      expect(fenced.deck().cards).toEqual([]);
      const res = await fetch(fenced.url + "/v1/threads/fake-suggest/settle", { method: "POST", headers: { authorization: `Bearer ${SECRET}` } });
      expect(res.status).toBe(404);
    } finally {
      fenced.stop();
    }
  });
});
