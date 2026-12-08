import { afterEach, expect, test } from "bun:test";
import { REVISE_WITHIN_MS } from "../voice/protocol.ts";
import { TranscriberError, type Corrector } from "../voice/transcriber.ts";
import { speechOptions, t3Cleanup, t3Transcriber } from "./speech.ts";

type Start = { type: "start"; options: ReturnType<typeof speechOptions> };

/**
 * T3's speech socket as the source describes it: one update per audio frame, the text after
 * frame n being `words[0..n]`, and `finished` with all heard so far on finish. `ticket` is the
 * status the ticket route answers with; `busy` refuses the start as T3 does.
 */
function fakeT3(opts: { words?: string[]; ticket?: number; busy?: boolean; cleanup?: (body: Record<string, unknown>) => string } = {}) {
  const starts: Start[] = [];
  const frames: number[] = [];
  const cleanups: Record<string, unknown>[] = [];
  const srv = Bun.serve<{ heard: number }>({
    port: 0,
    async fetch(req, s) {
      const url = new URL(req.url);
      if (url.pathname === "/api/auth/websocket-ticket/media") {
        const status = opts.ticket ?? 200;
        return status === 200 ? Response.json({ ticket: "t" }) : new Response("no", { status });
      }
      if (url.pathname === "/api/voice/post-process") {
        const body = (await req.json()) as Record<string, unknown>;
        cleanups.push(body);
        return Response.json({ text: opts.cleanup?.(body) ?? String(body.transcript) });
      }
      if (url.pathname === "/ws/voice" && url.searchParams.get("wsTicket") === "t" && s.upgrade(req, { data: { heard: 0 } })) return undefined;
      return new Response("no", { status: 404 });
    },
    websocket: {
      message(ws, msg) {
        const words = opts.words ?? [];
        const said = () => words.slice(0, ws.data.heard).join(" ");
        if (typeof msg !== "string") {
          frames.push(msg.byteLength);
          ws.data.heard++;
          ws.send(JSON.stringify({ type: "update", revision: ws.data.heard, text: said() ? { committed: said(), tentative: "" } : null }));
          return;
        }
        const m = JSON.parse(msg) as { type: string };
        if (m.type === "start") {
          starts.push(m as Start);
          if (opts.busy) {
            ws.send(JSON.stringify({ type: "error", message: "Live transcription failed. Please try recording again." }));
            return ws.close(1008, "Speech stream ended");
          }
          ws.send(JSON.stringify({ type: "ready" }));
        } else {
          ws.send(JSON.stringify({ type: "finished", text: said() }));
          ws.close(1000);
        }
      },
    },
  });
  servers.push(srv);
  return { origin: `http://127.0.0.1:${srv.port}`, starts, frames, cleanups };
}

const servers: { stop(force?: boolean): void }[] = [];
afterEach(() => servers.splice(0).forEach((s) => s.stop(true)));

/** 100 ms of 16 kHz s16le audio, as the glasses mic delivers it. */
const frame = () => new Uint8Array(3200);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("partials show the words heard so far, and the final is what T3 finished with", async () => {
  const t3 = fakeT3({ words: ["Run", "the", "tests"] });
  const partials: string[] = [];
  const finals: string[] = [];
  const session = t3Transcriber({ origin: t3.origin, token: "k" }).open({ onPartial: (t) => partials.push(t), onFinal: (t) => finals.push(t) });
  for (let i = 0; i < 3; i++) session.push(frame());
  await sleep(100);
  expect(await session.end()).toEqual({ text: "Run the tests" });
  expect(partials).toEqual(["Run", "Run the", "Run the tests"]);
  expect(finals).toEqual(["Run the tests"]);
  // The mic's 16-bit samples go as float32: twice the bytes.
  expect(t3.frames).toEqual([6400, 6400, 6400]);
});

test("the take ends itself once the words stop changing, as the ear's does on silence", async () => {
  const t3 = fakeT3({ words: ["Pause", "Jarvis"] });
  const finals: string[] = [];
  const session = t3Transcriber({ origin: t3.origin, token: "k", silenceMs: 500 }).open({ onFinal: (t) => finals.push(t) });
  for (let i = 0; i < 2 + 5; i++) session.push(frame());
  await sleep(200);
  expect(finals).toEqual(["Pause Jarvis"]);
  expect(await session.end()).toEqual({ text: "Pause Jarvis" });
});

test("a take in which nothing is heard ends empty", async () => {
  const t3 = fakeT3({ words: [] });
  const session = t3Transcriber({ origin: t3.origin, token: "k", noSpeechMs: 300 }).open();
  for (let i = 0; i < 3; i++) session.push(frame());
  await sleep(200);
  expect(await session.end()).toEqual({ text: "" });
});

test("the session's words travel within T3's limits, and a repeated spelling is dropped, not sent", async () => {
  const many = Array.from({ length: 120 }, (_, i) => `word${i}`);
  const options = speechOptions(["T-3PO", { term: "earClient.ts", aliases: ["ear client", "T-3PO"] }, "t-3po", "x".repeat(51), ...many]);
  expect(options.speechCustomWords.slice(0, 2)).toEqual([
    { term: "T-3PO", aliases: [] },
    { term: "earClient.ts", aliases: ["ear client"] },
  ]);
  expect(options.speechCustomWords).toHaveLength(100);
  expect(options.speechHints).toEqual(["T-3PO", "earClient.ts", "word0", "word1", "word2", "word3", "word4", "word5"]);

  const t3 = fakeT3({ words: ["ok"] });
  const session = t3Transcriber({ origin: t3.origin, token: "k" }).open({ hints: ["T-3PO", { term: "Jarvis", aliases: ["jarvas"] }] });
  session.push(frame());
  await session.end();
  expect(t3.starts[0]!.options.speechCustomWords).toEqual([{ term: "T-3PO", aliases: [] }, { term: "Jarvis", aliases: ["jarvas"] }]);
});

test("a refused token, an unreachable server and a busy T3 each fail the take with their own kind", async () => {
  const kindOf = async (origin: string) => {
    const session = t3Transcriber({ origin, token: "k" }).open();
    session.push(frame());
    return session.end().then(
      () => "ok",
      (e: TranscriberError) => e.kind,
    );
  };
  expect(await kindOf(fakeT3({ ticket: 401 }).origin)).toBe("unauthorized");
  expect(await kindOf("http://127.0.0.1:1")).toBe("unreachable");
  const busy = t3Transcriber({ origin: fakeT3({ busy: true }).origin, token: "k" }).open();
  busy.push(frame());
  await expect(busy.end()).rejects.toThrow("Live transcription failed");
});

test("a correction lands after the final within the cutoff; a late one, or one after cancel, never does", async () => {
  const t3 = fakeT3({ words: ["open", "ear", "client"] });
  const run = async (correct: Corrector, cancel = false) => {
    const heard: string[] = [];
    const session = t3Transcriber({ origin: t3.origin, token: "k", correct }).open({
      revise: true,
      context: ["Edit earClient.ts"],
      onFinal: (t) => heard.push(`final ${t}`),
      onRevised: (t) => heard.push(`revised ${t}`),
    });
    for (let i = 0; i < 3; i++) session.push(frame());
    await session.end();
    if (cancel) session.cancel();
    await sleep(REVISE_WITHIN_MS + 300);
    return heard;
  };
  const after = (ms: number): Corrector => async (text) => (await sleep(ms), `${text.replace("ear client", "earClient.ts")}.`);
  expect(await run(after(50))).toEqual(["final open ear client", "revised open earClient.ts."]);
  expect(await run(after(REVISE_WITHIN_MS + 100))).toEqual(["final open ear client"]);
  expect(await run(after(50), true)).toEqual(["final open ear client"]);
}, 10_000);

test("T3's cleanup gets the words as custom words and the thread's lines as the draft before the cursor", async () => {
  const t3 = fakeT3({ cleanup: () => "Make it 24." });
  const clean = t3Cleanup({ origin: t3.origin, token: "k" });
  expect(await clean("make it 42 sorry 24", { words: ["Jarvis"], context: ["You: hi", "Done."] })).toBe("Make it 24.");
  expect(t3.cleanups[0]).toEqual({
    options: { speechCustomWords: [{ term: "Jarvis", aliases: [] }], speechPostProcessingPrompt: { mode: "default", customInstructions: "" } },
    transcript: "make it 42 sorry 24",
    draft: { text: "You: hi\nDone.", selection: { start: 13, end: 13 } },
  });
});
