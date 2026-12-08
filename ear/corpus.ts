// The operator's own recordings for scripts/ear-bench.ts, uploaded from labs/ear-record.html.
// Each is <name>.wav beside <name>.json with its reference text. They hold the operator's voice,
// so they stay in the data directory with owner-only permissions and never reach a log.
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { wavPcm16 } from "../src/voice/wav.ts";

export const MAX_RECORDING_SECONDS = 30;
export const MAX_TEXT_LENGTH = 300;

/** The recorder's rounds: its 40 public sentences, and sentences made of the operator's own words (ear/round.ts). */
export type RoundName = "operator" | "words";

/** Saves one recording and returns its name. Throws on anything but 16 kHz 16-bit mono WAV of sane length. */
export function saveRecording(dir: string, recording: { id: string; text: string; wav: Uint8Array; set?: RoundName }, now = Date.now()): string {
  const text = recording.text.trim();
  if (!text || text.length > MAX_TEXT_LENGTH) throw new Error("text must be 1 to 300 characters");
  const seconds = wavPcm16(recording.wav).byteLength / 32000;
  if (seconds < 0.3 || seconds > MAX_RECORDING_SECONDS) throw new Error(`recording must be 0.3 to ${MAX_RECORDING_SECONDS} s, got ${seconds.toFixed(1)} s`);
  const id = recording.id.replace(/[^a-z0-9-]/gi, "").slice(0, 40) || "clip";
  const name = `${now}-${id}`;
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
  writeFileSync(join(dir, `${name}.wav`), recording.wav, { mode: 0o600 });
  writeFileSync(join(dir, `${name}.json`), JSON.stringify({ id, text, set: recording.set ?? "operator", seconds, recordedAt: new Date(now).toISOString() }) + "\n", { mode: 0o600 });
  return name;
}
