#!/usr/bin/env bun
// Streams a WAV to the running ear at real-time pace, in 100 ms frames, through the app's own
// client, then prints each partial with its time, the final text and the timings.
//
//   bun scripts/ear-check.ts <file.wav> [more.wav ...] [--url ws://127.0.0.1:8765]
//
// Time 0 is the first frame. "release" is the moment the last frame went out and end() was called.
import { parseArgs } from "node:util";
import { earSecret } from "../ear/secret.ts";
import { earTranscriber } from "../src/voice/earClient.ts";
import { wavPcm16 } from "../src/voice/wav.ts";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { url: { type: "string", default: "ws://127.0.0.1:8765" } } });
if (positionals.length === 0) throw new Error("usage: bun scripts/ear-check.ts <file.wav> [--url ws://host:port]");

const FRAME = 3200;
const transcriber = earTranscriber({ url: values.url, secret: earSecret() });
const sleepUntil = (t: number) => new Promise((r) => setTimeout(r, Math.max(0, t - performance.now())));

for (const file of positionals) {
  const pcm = wavPcm16(new Uint8Array(await Bun.file(file).arrayBuffer()));
  const seconds = pcm.length / 32000;
  const t0 = performance.now();
  const ms = () => (performance.now() - t0).toFixed(0).padStart(5);
  const partials: number[] = [];
  console.log(`${file} (${seconds.toFixed(2)} s)`);
  const session = transcriber.open({
    onPartial: (text) => {
      partials.push(performance.now() - t0);
      console.log(`  ${ms()} ms  partial  ${text}`);
    },
  });
  for (let i = 0; i * FRAME < pcm.length; i++) {
    await sleepUntil(t0 + i * 100);
    session.push(pcm.subarray(i * FRAME, (i + 1) * FRAME));
  }
  await sleepUntil(t0 + seconds * 1000);
  const release = performance.now();
  const { text } = await session.end();
  const latency = performance.now() - release;
  console.log(`  ${ms()} ms  final    ${text}`);
  const gaps = partials.slice(1).map((t, i) => t - partials[i]!);
  console.log(
    `  release->final ${latency.toFixed(0)} ms | ${partials.length} partials, ${(partials.length / seconds).toFixed(1)}/s, ` +
      `first at ${partials[0]?.toFixed(0) ?? "-"} ms, longest gap ${gaps.length ? Math.max(...gaps).toFixed(0) : "-"} ms`,
  );
}
