#!/usr/bin/env bun
// Proves the phone gateway against the T3 server in .env.local with one demo thread: runs
// gateway/main.ts (fenced to this checkout's demo tag), follows /v1/events, launches a busy demo
// thread, steers it with /say while it works, and waits for the deck event that says it finished.
//
//   bun scripts/gateway-live.ts | tee docs/shots/android/gateway-live.txt
//
// Run `bun scripts/demo.ts cleanup` afterwards.
import { markVisited } from "../src/t3/commands.ts";
import type { Deck } from "../gateway/deck.ts";
import { connectLive, withTimeout } from "./lib/live.ts";
import { demoTag } from "./lib/tag.ts";

const secret = crypto.randomUUID();
const port = 18792 + Math.floor(Math.random() * 1000);
const base = `http://127.0.0.1:${port}`;
const t0 = Date.now();
const say = (line: string) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(5)}s] ${line}`);
const auth = { authorization: `Bearer ${secret}` };

const gateway = Bun.spawn(["bun", "gateway/main.ts"], {
  env: { ...process.env, GATEWAY_PORT: String(port), GATEWAY_SECRET: secret },
  stdout: "ignore",
  stderr: "pipe",
});
const live = await connectLive();
let threadId = "";

try {
  for (let i = 0; i < 50; i++) {
    if (await fetch(`${base}/v1/deck`, { headers: auth }).then((r) => r.ok, () => false)) break;
    await Bun.sleep(100);
  }
  say(`gateway/main.ts on ${base}, fenced to "${demoTag()}..."`);
  say(`GET /v1/deck without the secret -> ${(await fetch(`${base}/v1/deck`)).status}`);

  const decks: Deck[] = [];
  const waiters = new Set<() => void>();
  const events = await fetch(`${base}/v1/events`, { headers: auth });
  void (async () => {
    const reader = events.body!.getReader();
    let buffer = "";
    for (;;) {
      const { value, done } = await reader.read().catch(() => ({ value: undefined, done: true }));
      if (done) return;
      buffer += new TextDecoder().decode(value);
      for (let end = buffer.indexOf("\n\n"); end >= 0; end = buffer.indexOf("\n\n")) {
        const data = /^event: deck\ndata: (.*)$/m.exec(buffer.slice(0, end))?.[1];
        buffer = buffer.slice(end + 2);
        if (!data) continue;
        const deck = JSON.parse(data) as Deck;
        decks.push(deck);
        say(`event: deck  t3=${deck.t3} working=${deck.working} cards=[${deck.cards.map((c) => `${c.glyph || " "} ${c.title}`).join(" | ")}]`);
        waiters.forEach((w) => w());
      }
    }
  })();
  const eventWhere = (check: (d: Deck) => boolean, ms: number) =>
    withTimeout(
      new Promise<Deck>((resolve) => {
        const w = () => {
          const d = decks.find(check);
          if (d) (waiters.delete(w), resolve(d));
        };
        waiters.add(w);
        w();
      }),
      ms,
      "a deck event",
    );

  threadId = await live.launchDemo(
    "gateway",
    "Run these shell commands one at a time, each as its own tool call: " +
      Array.from({ length: 6 }, (_, i) => `\`sleep 5; echo step ${i + 1}\``).join(", ") + ". Then reply DONE.",
  );
  await live.client.run(markVisited(threadId, (await live.waitShell(threadId, () => true)).updatedAt));
  say(`launched demo thread ${threadId}`);
  await live.waitShell(threadId, (t) => t.status === "running", 60_000);
  await Bun.sleep(8_000);

  const res = await fetch(`${base}/v1/threads/${threadId}/say`, {
    method: "POST",
    headers: { ...auth, "content-type": "application/json" },
    body: JSON.stringify({ text: "Also: make the first line of your HUD block exactly STEERED FROM THE PHONE." }),
  });
  say(`POST /v1/threads/${threadId}/say -> ${res.status} ${await res.text()}`);

  const done = await live.waitShell(threadId, (t) => t.status === "completed", 180_000);
  say(`T3 shell: thread completed at ${done.latestRunCompletedAt}`);
  const deck = await eventWhere((d) => d.cards.some((c) => c.id === threadId), 15_000);
  const lag = Date.now() - Date.parse(done.latestRunCompletedAt ?? "");
  say(`deck event carries the card, ${lag} ms after T3's completion time`);
  say(`card: ${JSON.stringify(deck.cards.find((c) => c.id === threadId))}`);
  say(`GET /v1/deck -> ${JSON.stringify(await fetch(`${base}/v1/deck`, { headers: auth }).then((r) => r.json()))}`);
} finally {
  gateway.kill();
  live.close();
  const log = await new Response(gateway.stderr).text();
  say(`gateway log: ${log.trim().split("\n")[0]}`);
}
process.exit(0);
