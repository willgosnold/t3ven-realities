// The Thread screen's reader end to end: the real kernel, drivers and client against the fake's
// `history` scenario, counting the history reads the fake serves.
import { afterEach, expect, test } from "bun:test";
import { createDrivers, run } from "../src/app/drivers.ts";
import { update, view } from "../src/hud/loop.ts";
import { initialState, type Msg, type State } from "../src/hud/state.ts";
import { connectT3, type T3Client } from "../src/t3/client.ts";
import type { Streams } from "../src/surface/surface.ts";
import { startFakeT3, type FakeT3 } from "./fake-t3.ts";

let fake: FakeT3;
let client: T3Client;
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  client?.close();
  fake?.stop();
});

/** The app on the fake, with every history read it makes counted. */
async function app() {
  fake = startFakeT3("history", { speed: 0.05 });
  await fake.ready;
  const reads: string[] = [];
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes("/history?")) reads.push(url);
    return realFetch(input, init);
  }) as typeof fetch;
  let state: State = initialState();
  const dispatch = (msg: Msg) => {
    const step = update(state, msg);
    state = step.state;
    for (const e of step.effects) run(drivers, e);
  };
  client = connectT3({ origin: fake.origin, token: "fake", onStatus: (status) => dispatch({ type: "t3.connection", status }), onShellItems: (items) => dispatch({ type: "t3.shell", items }) });
  const drivers = createDrivers({
    autoSend: false,
    client,
    digests: { watch: () => () => {}, reset() {} },
    dispatch,
    exit: () => {},
    log: () => {},
    mic: async () => true,
    streams: {} as Streams,
    threads: () => state.shell.threads.values(),
    t3poName: "T-3PO",
    transcriber: () => null,
    ear: () => null,
  });
  await until(() => state.shell.threads.has("fake-history"));
  return {
    reads,
    get state() {
      return state;
    },
    dispatch,
    /** The body's text, its wrapped lines joined back into one. */
    body: () => (view(state).body.kind === "text" ? (view(state).body as { text: string }).text.replace(/\s+/g, " ") : ""),
  };
}

const until = async <T>(read: () => T | null | undefined | false, ms = 8000): Promise<T> => {
  const end = Date.now() + ms;
  for (;;) {
    const v = read();
    if (v) return v;
    if (Date.now() > end) throw new Error("timed out");
    await Bun.sleep(5);
  }
};

const back: Msg = { type: "scroll", edge: "top" };

test("opening a thread with more history reads none; stepping back reads one page at a time, to the first message", async () => {
  const a = await app();
  a.dispatch({ type: "nav.restore", screens: [{ kind: "thread", threadId: "fake-history" }] });
  await until(() => a.state.feeds.get("fake-history")?.synchronized && a.body().includes("Ledger export batched"));
  await Bun.sleep(300);
  expect(a.reads).toEqual([]);
  expect(a.state.feeds.get("fake-history")?.older).not.toBeNull();

  // The window holds turns 7 to 9, five entries before the reply. Two back from the reply is
  // still three entries from the oldest; the third comes within two of it, and reads one page.
  for (let i = 0; i < 2; i++) (a.dispatch(back), await Bun.sleep(20));
  expect(a.body()).toBe("PR 31 opened: Batch the ledger export queries. Checks are running.");
  expect(a.reads).toEqual([]);
  a.dispatch(back);
  await Bun.sleep(20);
  expect(a.reads.length).toBe(1);
  await until(() => a.state.histories.get("fake-history")?.said.length);

  // Walk back to the first message: the second page fails once, and a swipe back asks again.
  const seen = new Set<string>();
  for (let i = 0; i < 40 && a.body() !== "Start of thread"; i++) {
    seen.add(a.body());
    a.dispatch(back);
    await Bun.sleep(150);
  }
  expect(a.body()).toBe("Start of thread");
  expect([...seen]).toContain("You: Find why the ledger export takes minutes.");
  expect([...seen]).toContain("From agent: Run the export against staging.");
  expect([...seen].some((t) => t.startsWith("The export runs one query per row"))).toBe(true);
  // The first turn's earlier reply is not its last, so it is not an entry.
  expect([...seen]).not.toContain("Reading the export code first.");
  // Three pages before the window, one of them read twice after it failed; never the whole thread at once.
  expect(a.reads.length).toBe(4);
  expect(new Set(a.reads).size).toBe(3);

  a.dispatch({ type: "double" });
  expect(a.state.histories.size).toBe(0);
}, 30_000);
