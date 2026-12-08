#!/usr/bin/env bun
// A microphone for the headless simulator. The simulator captures through ALSA's default device,
// so this writes an ALSA config whose default capture device reads raw 16 kHz s16le mono PCM from
// a FIFO, and keeps that FIFO fed in real time: silence, or a WAV when you ask for one.
//
//   bun scripts/ear-sim-mic.ts serve &        # write the config, then feed the FIFO until killed
//   ALSA_CONFIG_PATH=.sim/asound.conf bun scripts/sim.ts up --path /labs/ear.html
//   bun scripts/ear-sim-mic.ts play ear/fixtures/new-thread-oauth.wav
//
// The config applies only to processes started with ALSA_CONFIG_PATH set. State lives in .sim/.
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync, writeSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { wavPcm16 } from "../src/voice/wav.ts";
import { repoRoot } from "./lib/tag.ts";

const dir = join(repoRoot, ".sim");
const fifo = join(dir, "mic.fifo");
const queue = join(dir, "mic.play");
const FRAME = 3200;

const config = (fifoPath: string) => `</usr/share/alsa/alsa.conf>
pcm.!default {
  type plug
  slave { pcm "t3ven_mic"; format S16_LE; rate 16000; channels 1 }
}
pcm.t3ven_mic {
  type file
  slave.pcm "null"
  file "/dev/null"
  infile "${fifoPath}"
  format "raw"
}
`;

async function serve() {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "asound.conf"), config(fifo));
  if (!existsSync(fifo) && spawnSync("mkfifo", [fifo]).status !== 0) throw new Error("mkfifo failed");
  console.log(`mic: config in ${join(dir, "asound.conf")}`);
  let playing: Uint8Array | null = null;
  let at = 0;
  for (;;) {
    // The simulator opens the device when the app turns the mic on and closes it when the app
    // turns it off. Opening the FIFO blocks until it does.
    const fd = openSync(fifo, "w");
    console.log("mic: open");
    const t0 = performance.now();
    try {
      for (let i = 0; ; i++) {
        if (!playing && existsSync(queue)) {
          const file = readFileSync(queue, "utf8").trim();
          rmSync(queue);
          playing = wavPcm16(new Uint8Array(readFileSync(file)));
          at = 0;
          console.log(`mic: playing ${file}`);
        }
        const frame = new Uint8Array(FRAME);
        if (playing) {
          frame.set(playing.subarray(at, at + FRAME));
          at += FRAME;
          if (at >= playing.length) playing = null;
        }
        writeSync(fd, frame);
        await Bun.sleep(Math.max(0, t0 + (i + 1) * 100 - performance.now()));
      }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EPIPE") throw e;
      console.log("mic: closed");
    } finally {
      closeSync(fd);
    }
  }
}

const [cmd, arg] = process.argv.slice(2);
if (cmd === "serve") await serve();
else if (cmd === "play" && arg) writeFileSync(queue, join(process.cwd(), arg));
else throw new Error("usage: ear-sim-mic.ts serve | play <file.wav>");
