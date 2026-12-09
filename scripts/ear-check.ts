#!/usr/bin/env bun
// Streams WAVs to the running ear at real-time pace, in 100 ms frames, through the app's own
// client, then prints each partial with its time, the final text and the timings.
//
//   bun scripts/ear-check.ts <file.wav> [more.wav ...] [--url ws://127.0.0.1:8765] [--hints a,b]
//   bun scripts/ear-check.ts <file.wav> --hands-free
//   bun scripts/ear-check.ts <file.wav> --revise   also wait for the ear's correction of the final
//
// Time 0 is the first frame. By default the last frame goes out and end() is called at once, as
// on release: "release->final". With --hands-free nothing calls end(). Silence keeps flowing as
// from an open mic until the ear ends the utterance itself: "speech end->final", from the last
// loud sample in the file.
import { parseArgs } from "node:util";
import { earSecret } from "../ear/secret.ts";
import { earTranscriber } from "../src/voice/earClient.ts";
import { wavPcm16 } from "../src/voice/wav.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    url: { type: "string", default: "ws://127.0.0.1:8765" },
    hints: { type: "string", default: "" },
    "hands-free": { type: "boolean", default: false },
    revise: { type: "boolean", default: false },
  },
});
if (positionals.length === 0) throw new Error("usage: bun scripts/ear-check.ts <file.wav> [--url ws://host:port] [--hints a,b] [--hands-free]");

const FRAME = 3200;
const LOUD = 500; // about -36 dBFS
const transcriber = earTranscriber({ url: values.url, secret: earSecret(), practice: true });
const hints = values.hints ? values.hints.split(",") : [];
const sleepUntil = (t: number) => new Promise((r) => setTimeout(r, Math.max(0, t - performance.now())));

function lastLoudMs(pcm: Uint8Array): number {
  const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  for (let i = pcm.length / 2 - 1; i >= 0; i--) if (Math.abs(view.getInt16(i * 2, true)) > LOUD) return (i / 16000) * 1000;
  return 0;
}

for (const file of positionals) {
  const pcm = wavPcm16(new Uint8Array(await Bun.file(file).arrayBuffer()));
  const seconds = pcm.length / 32000;
  const t0 = performance.now();
  const ms = () => (performance.now() - t0).toFixed(0).padStart(5);
  const partials: number[] = [];
  let finalAt = 0;
  let revised: { text: string; at: number } | null = null;
  console.log(`${file} (${seconds.toFixed(2)} s)`);
  const session = transcriber.open({
    hints,
    onPartial: (text) => {
      partials.push(performance.now() - t0);
      console.log(`  ${ms()} ms  partial  ${text}`);
    },
    onFinal: () => (finalAt = performance.now()),
    revise: values.revise,
    onRevised: (text) => (revised = { text, at: performance.now() }),
  });
  for (let i = 0; i * FRAME < pcm.length; i++) {
    await sleepUntil(t0 + i * 100);
    session.push(pcm.subarray(i * FRAME, (i + 1) * FRAME));
  }
  await sleepUntil(t0 + seconds * 1000);
  const release = performance.now();
  if (values["hands-free"]) {
    for (let i = 0; !finalAt && i < 600; i++) {
      session.push(new Uint8Array(FRAME));
      await sleepUntil(release + (i + 1) * 100);
    }
  }
  const { text } = await session.end();
  console.log(`  ${ms()} ms  final    ${text}`);
  if (values.revise) {
    await new Promise((r) => setTimeout(r, 1700));
    const r = revised as { text: string; at: number } | null;
    console.log(r ? `  ${(r.at - t0).toFixed(0).padStart(5)} ms  revised  ${r.text}  (final->revised ${(r.at - finalAt).toFixed(0)} ms)` : "  no revision");
  }
  const latency = values["hands-free"] ? `speech end->final ${(finalAt - t0 - lastLoudMs(pcm)).toFixed(0)} ms` : `release->final ${(finalAt - release).toFixed(0)} ms`;
  const gaps = partials.slice(1).map((t, i) => t - partials[i]!);
  console.log(
    `  ${latency} | ${partials.length} partials, ${(partials.length / seconds).toFixed(1)}/s, ` +
      `first at ${partials[0]?.toFixed(0) ?? "-"} ms, longest gap ${gaps.length ? Math.max(...gaps).toFixed(0) : "-"} ms`,
  );
}
