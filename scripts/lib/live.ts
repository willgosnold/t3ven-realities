// Helpers for scripts that talk to a T3 server: a connected client, the shell as a map, and
// waits on a thread's feed or shell row. Bun loads .env.local, so VITE_T3_* come from there.
import { connectT3, type T3Client } from "../../src/t3/client.ts";
import { launchThread as launchCommand, type LaunchThreadInput, type RuntimeMode } from "../../src/t3/commands.ts";
import type { ThreadFeed, ThreadId, ThreadShell } from "../../src/t3/types.ts";
import { demoTag } from "./tag.ts";

export interface Live {
  client: T3Client;
  shell: Map<ThreadId, ThreadShell>;
  /** Resolves with the shell row once `check` holds for it. */
  waitShell(threadId: ThreadId, check: (t: ThreadShell) => boolean, ms?: number): Promise<ThreadShell>;
  /** Resolves once the thread has left the active shell (archived or deleted). */
  waitGone(threadId: ThreadId, ms?: number): Promise<void>;
  /** Subscribes to a thread and resolves with the feed once `check` holds. Keeps the subscription. */
  waitFeed(threadId: ThreadId, check: (f: ThreadFeed) => boolean, ms?: number): Promise<ThreadFeed>;
  /** Launches a demo thread: this checkout's tag, the demo project, Claude Haiku. */
  launchDemo(name: string, text: string, runtimeMode?: RuntimeMode): Promise<ThreadId>;
  close(): void;
}

export const HAIKU = { instanceId: "claudeAgent", model: "claude-haiku-5-5" };

export async function connectLive(origin = process.env.VITE_T3_ORIGIN, token = process.env.VITE_T3_TOKEN): Promise<Live> {
  if (!origin || !token) throw new Error("Missing VITE_T3_ORIGIN or VITE_T3_TOKEN. Run scripts/dev-env.sh.");
  const shell = new Map<ThreadId, ThreadShell>();
  const listeners = new Set<() => void>();
  let synced!: () => void;
  const ready = new Promise<void>((r) => (synced = r));
  const client = connectT3({
    origin,
    token,
    onStatus() {},
    onShellItems(items) {
      for (const item of items) {
        if (item.kind === "snapshot" && !item.enrichment) {
          shell.clear();
          for (const t of item.threads) shell.set(t.id, t);
        } else if (item.kind === "thread.updated" && item.location === "active") shell.set(item.thread.id, item.thread);
        else if (item.kind === "thread.updated" || item.kind === "thread.removed") {
          shell.delete(item.kind === "thread.removed" ? item.threadId : item.thread.id);
        }
        else if (item.kind === "synchronized") synced();
      }
      listeners.forEach((f) => f());
    },
  });
  await withTimeout(ready, 15_000, "shell synchronized");

  const feeds = new Map<ThreadId, { feed: ThreadFeed | null; listeners: Set<() => void> }>();
  function feedEntry(threadId: ThreadId) {
    let entry = feeds.get(threadId);
    if (!entry) {
      const e = { feed: null as ThreadFeed | null, listeners: new Set<() => void>() };
      client.subscribeThread(threadId, (f) => {
        e.feed = f;
        e.listeners.forEach((l) => l());
      });
      feeds.set(threadId, e);
      entry = e;
    }
    return entry;
  }

  const waitOn = <T>(subscribe: Set<() => void>, read: () => T | null, ms: number, what: string) =>
    withTimeout(
      new Promise<T>((resolve) => {
        const check = () => {
          const v = read();
          if (v !== null) {
            subscribe.delete(check);
            resolve(v);
          }
        };
        subscribe.add(check);
        check();
      }),
      ms,
      what,
    );

  return {
    client,
    shell,
    waitShell: (id, check, ms = 60_000) =>
      waitOn(listeners, () => {
        const t = shell.get(id);
        return t && check(t) ? t : null;
      }, ms, `shell row of ${id}`),
    waitGone: (id, ms = 60_000) => waitOn(listeners, () => (shell.has(id) ? null : true), ms, `${id} to leave the shell`).then(() => {}),
    waitFeed(id, check, ms = 90_000) {
      const entry = feedEntry(id);
      return waitOn(entry.listeners, () => (entry.feed && entry.feed.synchronized && check(entry.feed) ? entry.feed : null), ms, `feed of ${id}`);
    },
    async launchDemo(name, text, runtimeMode = "full-access") {
      const projectId = process.env.T3VEN_DEMO_PROJECT;
      if (!projectId) throw new Error("Missing T3VEN_DEMO_PROJECT. Run scripts/dev-env.sh.");
      const input: LaunchThreadInput = { projectId, title: `${demoTag()}: ${name}`, text, model: HAIKU, runtimeMode };
      const result = (await client.run(launchCommand(input))) as { threadId: string };
      return result.threadId;
    },
    close: () => client.close(),
  };
}

export function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms waiting for ${what}`)), ms);
    p.then((v) => (clearTimeout(timer), resolve(v)), (e) => (clearTimeout(timer), reject(e)));
  });
}

/** One line per feed field, for script output. */
export function describeFeed(f: ThreadFeed): string {
  const lines = [`status ${f.status}${f.activeRunId ? ` (run ${f.activeRunId.slice(-12)})` : ""}, seq ${f.sequence}`];
  for (const a of f.activity) lines.push(`  ${a.state === "running" ? ">" : a.state === "failed" ? "x" : " "} ${a.label}`);
  if (f.pending) lines.push(`  pending ${JSON.stringify(f.pending)}`);
  if (f.reply) lines.push(`  reply${f.reply.streaming ? " (streaming)" : ""}: ${JSON.stringify(f.reply.text.slice(0, 160))}`);
  return lines.join("\n");
}
