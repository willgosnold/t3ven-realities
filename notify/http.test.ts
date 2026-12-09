import { expect, test } from "bun:test";
import type { ShellItem, ThreadShell } from "../src/t3/types.ts";
import type { Trust } from "../tailnet/trust.ts";
import { compose, emptyOutbox, enqueue, initialWatch, step } from "./core.ts";
import { notifyRoutes, type Mailbox } from "./http.ts";
import { refusalLog } from "../tailnet/refused.ts";

const T0 = Date.parse("2026-12-08T10:00:00Z");
const trust: Trust = { login: "op@github", origins: [] };

const thread = (over: Partial<ThreadShell> = {}): ThreadShell => ({
  id: "t1",
  projectId: "p1",
  title: "demo: fix login",
  status: "running",
  pendingRuntimeRequest: null,
  lastError: null,
  updatedAt: new Date(T0 - 60_000).toISOString(),
  settledAt: null,
  settledOverride: null,
  archivedAt: null,
  parentThreadId: null,
  ...over,
});

/** A notifier holding one finished thread's alert for the glasses. */
function oneAlert(): Mailbox {
  const snapshot: ShellItem = { kind: "snapshot", snapshotSequence: 1, threads: [thread()], archivedThreads: [], projects: [{ id: "p1", title: "web" }], enrichment: false };
  const done: ShellItem = { kind: "thread.updated", sequence: 2, location: "active", thread: thread({ status: "completed", updatedAt: new Date(T0 - 30_000).toISOString() }) };
  const seeded = step(initialWatch(), [snapshot]).watch;
  const r = step(seeded, [done]);
  const alert = r.alerts[0]!;
  return { watches: new Map([["home", r.watch]]), outbox: enqueue(emptyOutbox(), alert, compose(alert, { reply: "Fixed the login", question: null })) };
}

function serve(box: Mailbox) {
  const logs: Record<string, unknown>[] = [];
  const route = notifyRoutes(box, { trust, log: (e) => logs.push(e as Record<string, unknown>), now: () => T0 });
  const poll = (headers: Record<string, string> = {}) =>
    route(new Request("http://127.0.0.1:8791/even/notify", { method: "POST", headers, body: JSON.stringify({ receivedIds: [] }) })).then(async (r) => ({ status: r.status, body: (await r.json()) as { notification?: { available: boolean } } }));
  return { poll, logs };
}

test("the operator's poll through Tailscale Serve gets the card", async () => {
  const { poll } = serve(oneAlert());
  const r = await poll({ "tailscale-user-login": "op@github" });
  expect(r.status).toBe(200);
  expect(r.body.notification?.available).toBe(true);
});

test("a poll with no tailnet login is refused and the alert stays for the glasses", async () => {
  const box = oneAlert();
  const { poll } = serve(box);
  expect((await poll()).status).toBe(401);
  expect(box.outbox.pending).toHaveLength(1);
  expect((await poll({ "tailscale-user-login": "op@github" })).body.notification?.available).toBe(true);
});

test("a poll from a page the operator's login does not cover is refused, and the log says what to add", async () => {
  const box = oneAlert();
  const { poll, logs } = serve(box);
  expect((await poll({ "tailscale-user-login": "op@github", origin: "https://evenhub.example" })).status).toBe(401);
  expect(box.outbox.pending).toHaveLength(1);
  expect(JSON.stringify(logs)).toContain('refused a poll from https://evenhub.example; if it is the Even app, allow it on the phone page or add it to \\"origins\\" in');
});

test("the notifier lists a poll refused for its page's origin, for the phone page to allow", async () => {
  const box = oneAlert();
  const refused = refusalLog({ trust, now: () => T0 });
  const route = notifyRoutes(box, { trust, log: () => {}, now: () => T0, refused });
  await route(new Request("http://127.0.0.1:8791/even/notify", { method: "POST", headers: { "tailscale-user-login": "op@github", origin: "https://evenhub.example" } }));
  const res = await route(new Request("http://127.0.0.1:8791/even/v1/refused"));
  expect(await res.json()).toEqual({ refused: [{ origin: "https://evenhub.example", count: 1, lastAt: T0 }] });
});
