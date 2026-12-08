// Synthetic speech for the benches and the lexicon's probe: Piper voices, one process per voice
// reading all its lines (ear/say.py), niced, since bob is shared. Each WAV comes out 16 kHz mono
// with 250 ms of silence before the speech and 300 ms after it. Needs uv.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { wavPcm16 } from "../src/voice/wav.ts";
import { ensureModel } from "./models.ts";

/** The five voices of the names corpus: name, sherpa-onnx release, model file. */
export const VOICES = [
  ["lessac", "vits-piper-en_US-lessac-high-fp16", "en_US-lessac-high"],
  ["kristin", "vits-piper-en_US-kristin-medium-fp16", "en_US-kristin-medium"],
  ["norman", "vits-piper-en_US-norman-medium-fp16", "en_US-norman-medium"],
  ["alan", "vits-piper-en_GB-alan-medium-fp16", "en_GB-alan-medium"],
  ["cori", "vits-piper-en_GB-cori-medium-fp16", "en_GB-cori-medium"],
] as const;

/** Voices no probe uses, for testing on speech the lexicon never heard. */
export const OTHER_VOICES = [
  ["ryan", "vits-piper-en_US-ryan-medium-fp16", "en_US-ryan-medium"],
  ["jenny", "vits-piper-en_GB-jenny_dioco-medium-fp16", "en_GB-jenny_dioco-medium"],
] as const;

export type Voice = (typeof VOICES)[number] | (typeof OTHER_VOICES)[number];

/** Any-rate 16-bit mono WAV to 16 kHz, linear interpolation, padded with silence. */
export function to16k(file: Uint8Array): Uint8Array {
  const rate = new DataView(file.buffer, file.byteOffset).getUint32(24, true);
  const data = file.subarray(44);
  const src = new Int16Array(data.slice().buffer);
  const n = Math.floor((src.length * 16000) / rate);
  const out = new Int16Array(4000 + n + 4800);
  for (let i = 0; i < n; i++) {
    const x = (i * rate) / 16000;
    const i0 = Math.floor(x);
    out[4000 + i] = Math.round((src[i0] ?? 0) * (1 - (x - i0)) + (src[i0 + 1] ?? 0) * (x - i0));
  }
  const wav = new Uint8Array(44 + out.byteLength);
  const v = new DataView(wav.buffer);
  const tag = (at: number, s: string) => wav.set([...s].map((c) => c.charCodeAt(0)), at);
  tag(0, "RIFF");
  v.setUint32(4, 36 + out.byteLength, true);
  tag(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, 16000, true);
  v.setUint32(28, 32000, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  tag(36, "data");
  v.setUint32(40, out.byteLength, true);
  wav.set(new Uint8Array(out.buffer), 44);
  wavPcm16(wav);
  return wav;
}

export interface Line {
  voice: Voice;
  text: string;
  /** Where the 16 kHz WAV goes. */
  out: string;
}

/** Speaks every line, all voices at once. */
export async function say(lines: readonly Line[]): Promise<void> {
  const byVoice = new Map<Voice, Line[]>();
  for (const l of lines) byVoice.set(l.voice, [...(byVoice.get(l.voice) ?? []), l]);
  await Promise.all(
    [...byVoice].map(async ([[name, model, onnx], mine]) => {
      const dir = await ensureModel(model, "tts-models");
      const p = Bun.spawn(["nice", "-n", "10", "uv", "run", "-q", join(import.meta.dir, "say.py"), join(dir, `${onnx}.onnx`)], { stdin: "pipe", stdout: "ignore", stderr: "ignore" });
      p.stdin.write(mine.map((l) => JSON.stringify({ text: l.text, out: l.out })).join("\n") + "\n");
      await p.stdin.end();
      // Not its stderr: a traceback can quote a line, and the lines can be the operator's words.
      const code = await p.exited;
      if (code !== 0) throw new Error(`piper failed for ${name}, exit ${code}`);
    }),
  );
  for (const l of lines) writeFileSync(l.out, to16k(new Uint8Array(readFileSync(l.out))));
}
