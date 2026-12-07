// The ear service and the app's client, end to end over a real socket, with a fake engine whose
// text says how much audio it decoded.
import { afterEach, expect, test } from "bun:test";
import { earTranscriber } from "../src/voice/earClient.ts";
import { TranscriberError } from "../src/voice/transcriber.ts";
import { serveEar, type Engine } from "./serve.ts";

const SECRET = "test-secret";
const FRAME_BYTES = 3200; // 100 ms

let servers: { stop(force?: boolean): unknown }[] = [];
afterEach(() => {
  for (const s of servers) s.stop(true);
  servers = [];
});

function start(engine: Partial<Engine> = {}) {
  const calls = { final: 0 };
  const server = serveEar({
    hostname: "127.0.0.1",
    port: 0,
    secret: SECRET,
    partialEveryMs: 100,
    engine: {
      partial: engine.partial ?? (async (s) => `heard ${s.length / 1600} frames`),
      final: async (s) => {
        calls.final++;
        return engine.final ? engine.final(s) : `final ${s.length / 1600} frames`;
      },
    },
  });
  servers.push(server);
  return { url: `ws://127.0.0.1:${server.port}`, calls };
}

const frame = (value = 1000) => {
  const bytes = new Uint8Array(FRAME_BYTES);
  new DataView(bytes.buffer).setInt16(0, value, true);
  return bytes;
};
const tick = () => new Promise((r) => setTimeout(r, 20));
const rejection = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => e as TranscriberError);

test("partials arrive while audio streams, and the final covers every frame pushed", async () => {
  const { url } = start();
  const partials: string[] = [];
  const session = earTranscriber({ url, secret: SECRET }).open({ onPartial: (t) => partials.push(t) });
  for (let i = 0; i < 5; i++) {
    session.push(frame());
    await tick();
  }
  expect(partials.length).toBeGreaterThan(0);
  expect(partials.at(-1)).toMatch(/^heard \d frames$/);
  expect(await session.end()).toEqual({ text: "final 5 frames" });
});

test("frames pushed before the socket opens are not lost", async () => {
  const { url } = start();
  const session = earTranscriber({ url, secret: SECRET }).open();
  for (let i = 0; i < 3; i++) session.push(frame());
  expect(await session.end()).toEqual({ text: "final 3 frames" });
});

test("a frame split across messages mid-sample decodes to the same audio", async () => {
  let got: Float32Array | null = null;
  const { url } = start({ final: async (s) => ((got = s), "ok") });
  const session = earTranscriber({ url, secret: SECRET }).open();
  const whole = frame(-12345);
  session.push(whole.subarray(0, 1));
  session.push(whole.subarray(1));
  await session.end();
  expect(got!.length).toBe(1600);
  expect(got![0]).toBeCloseTo(-12345 / 32768, 6);
});

test("a wrong secret rejects as unauthorized and reports it at once", async () => {
  const { url, calls } = start();
  const errors: TranscriberError[] = [];
  const session = earTranscriber({ url, secret: "wrong" }).open({ onError: (e) => errors.push(e) });
  session.push(frame());
  const error = await rejection(session.end());
  expect(error?.kind).toBe("unauthorized");
  expect(errors.map((e) => e.kind)).toEqual(["unauthorized"]);
  expect(calls.final).toBe(0);
});

test("an ear that is not running rejects as unreachable", async () => {
  const { url } = start();
  servers.pop()!.stop(true);
  const error = await rejection(earTranscriber({ url, secret: SECRET }).open().end());
  expect(error?.kind).toBe("unreachable");
});

test("cancel drops the utterance: end rejects and the ear never decodes a final", async () => {
  const { url, calls } = start();
  const session = earTranscriber({ url, secret: SECRET }).open();
  session.push(frame());
  await tick();
  session.cancel();
  const error = await rejection(session.end());
  expect(error?.kind).toBe("cancelled");
  await tick();
  expect(calls.final).toBe(0);
});

test("an engine failure reaches the caller as failed, with the reason", async () => {
  const { url } = start({ final: async () => Promise.reject(new Error("model exploded")) });
  const session = earTranscriber({ url, secret: SECRET }).open();
  session.push(frame());
  const error = await rejection(session.end());
  expect(error?.kind).toBe("failed");
  expect(error?.message).toContain("model exploded");
});
