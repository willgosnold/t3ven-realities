// Proves the protocol path with no simulator: the shell renders, and one thread's feed reads.
// Against the live server from .env.local (bun loads it), or the fake with --fake [scenario].
//
//   bun scripts/smoke.ts [--fake [scenario]]
import { connectT3 } from "../src/t3/client.ts";
import { view } from "../src/hud/loop.ts";
import { applyShellItems, emptyShell } from "../src/hud/shell.ts";
import { initialState } from "../src/hud/state.ts";
import { describeFeed } from "./lib/live.ts";
import { startFakeT3 } from "./fake-t3.ts";

const args = process.argv.slice(2);
const fakeAt = args.indexOf("--fake");
const fake = fakeAt >= 0 ? startFakeT3(args[fakeAt + 1] ?? "all") : null;
if (fake) await fake.ready;
const origin = fake?.origin ?? process.env.VITE_T3_ORIGIN;
const token = fake ? "fake" : process.env.VITE_T3_TOKEN;
if (!origin || !token) throw new Error("Missing VITE_T3_ORIGIN / VITE_T3_TOKEN. Run scripts/dev-env.sh.");

let shell = emptyShell();
const client = connectT3({
  origin,
  token,
  onStatus: (s) => console.error(`[status] ${s}`),
  onShellItems(items) {
    shell = applyShellItems(shell, items);
    if (items.some((i) => i.kind === "synchronized")) synced();
  },
});
let synced!: () => void;
await within(new Promise<void>((r) => (synced = r)), "the shell");

const page = view({ ...initialState(), shell, connection: "live" });
console.log(`threads in shell: ${shell.threads.size}, projects: ${shell.projects.size}, sequence: ${shell.sequence}`);
if (page.body.kind === "menu") page.body.items.forEach((item, i) => console.log(`${String(i).padStart(2)}| ${item.label}`));

const first = [...shell.threads.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
if (first) {
  const feed = await within(new Promise<import("../src/t3/types.ts").ThreadFeed>((resolve) => {
    client.subscribeThread(first.id, (f) => f.synchronized && resolve(f));
  }), "a thread feed");
  console.log(`feed of the newest thread (${feed.activity.length} activity lines):`);
  console.log(describeFeed(feed).split("\n").slice(0, 1).join("\n"));
}
client.close();
fake?.stop();
process.exit(0);

function within<T>(p: Promise<T>, what: string): Promise<T> {
  return Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(new Error(`timed out waiting for ${what}`)), 15_000))]);
}
