#!/usr/bin/env bun
// The open-ear journey's audio through the real ear, with no simulator: its own ear server, the
// ear's engine, and the app's ear client, fed 100 ms frames at real time as the glasses send them.
// Two sessions per run, as the journey opens them: on the deck, "Hey T-3PO, start a new thread";
// then on a thread's screen, a stretch with no name, quiet until 9 s after it began, and the same
// phrase again. Each run starts the speech after a different lead, so the reads fall at different
// places in each stretch. Fixture audio only.
//
//   nice bun scripts/open-ear-replay.ts [--runs 30] [--silence-ms 1000]
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { sherpaEngine } from "../ear/engine.ts";
import { serveEar } from "../ear/serve.ts";
import { WAKE_DEFAULTS, wakeNames } from "../src/voice/address.ts";
import { earTranscriber } from "../src/voice/earClient.ts";
import { wavPcm16 } from "../src/voice/wav.ts";

const { values } = parseArgs({ options: { runs: { type: "string", default: "30" }, "silence-ms": { type: "string", default: "1000" } } });
const FRAME = 3200;
const quiet = (ms: number) => new Uint8Array((Math.round(ms / 100) * FRAME));
const clip = (f: string) => wavPcm16(new Uint8Array(readFileSync(f)));
const cat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((at, p) => (out.set(p, at), at + p.length), 0);
  return out;
};
const hey = clip("ear/fixtures/hey-t3po-new-thread.wav");
const other = clip("ear/fixtures/run-tests-commit.wav");

// The journey's ear runs with a 1 s silence (scripts/verify.ts).
const engine = await sherpaEngine({ threads: 2, silenceMs: Number(values["silence-ms"]) });
const server = serveEar({ hostname: "127.0.0.1", port: 0, secret: "replay", engine });
const ear = earTranscriber({ url: `ws://127.0.0.1:${server.port}`, secret: "replay", practice: true });

/** One wake session fed `audio` at real time, until the take that a wake opens has its final. `at`: seconds of audio sent when it woke. */
async function session(audio: Uint8Array): Promise<{ at: number | null; text: string }> {
  let sent = 0;
  let at: number | null = null;
  const text = await new Promise<string>((resolve) => {
    const s = ear.open({ hints: ["T-3PO", ...wakeNames(WAKE_DEFAULTS)], wake: { phrases: WAKE_DEFAULTS, onWoke: () => (at = sent / 10) }, onFinal: resolve, onError: () => resolve("") });
    void (async () => {
      const t0 = performance.now();
      for (; sent * FRAME < audio.length && (at === null || sent / 10 < at + 5); sent++) {
        s.push(audio.subarray(sent * FRAME, (sent + 1) * FRAME));
        await Bun.sleep(Math.max(0, t0 + (sent + 1) * 100 - performance.now()));
      }
      s.cancel();
      resolve("");
    })();
  });
  return { at, text };
}

const runs = Number(values.runs);
const tally = { deck: 0, thread: 0, falseWake: 0 };
for (let r = 0; r < runs; r++) {
  const lead = (r * 700) % 3000;
  const deck = await session(cat(quiet(500 + lead), hey, quiet(3000)));
  // The no-name stretch, then quiet until 9 s after it began, then the phrase and 20 s to wake.
  const before = cat(quiet(2800 + lead), other, quiet(9000 - 3200));
  const thread = await session(cat(before, hey, quiet(20_000)));
  const early = thread.at !== null && thread.at * 10 * FRAME < before.length;
  if (deck.at !== null) tally.deck++;
  if (early) tally.falseWake++;
  else if (thread.at !== null) tally.thread++;
  const said = (w: { at: number | null; text: string }) => (w.at === null ? "MISSED" : `woke ("${w.text}")`);
  console.log(`run ${r + 1}, lead ${lead} ms: deck ${said(deck)}; thread ${early ? "WOKE ON THE STRETCH WITH NO NAME" : said(thread)}`);
}
console.log(`\n${runs} runs: deck woke ${tally.deck}, the stretch with no name woke ${tally.falseWake}, thread woke ${tally.thread} after the stretch with no name.`);
server.stop(true);
process.exit(0);
