import { expect, test } from "bun:test";
import { wavPcm16 } from "./wav.ts";

function wav(rate: number, pcm: number[], extraChunk = false): Uint8Array {
  const extra = extraChunk ? 8 + 3 + 1 : 0; // an odd-sized LIST chunk, padded to even
  const bytes = new Uint8Array(44 + extra + pcm.length * 2);
  const v = new DataView(bytes.buffer);
  const put = (at: number, s: string) => [...s].forEach((c, i) => (bytes[at + i] = c.charCodeAt(0)));
  put(0, "RIFF");
  v.setUint32(4, bytes.length - 8, true);
  put(8, "WAVE");
  put(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  let at = 36;
  if (extraChunk) {
    put(at, "LIST");
    v.setUint32(at + 4, 3, true);
    at += extra;
  }
  put(at, "data");
  v.setUint32(at + 4, pcm.length * 2, true);
  pcm.forEach((s, i) => v.setInt16(at + 8 + i * 2, s, true));
  return bytes;
}

test("returns the sample bytes of a 16 kHz mono WAV, skipping other chunks", () => {
  const pcm = wavPcm16(wav(16000, [1, -2, 300], true));
  expect([...new Int16Array(pcm.slice().buffer)]).toEqual([1, -2, 300]);
});

test("refuses audio the glasses would never send", () => {
  expect(() => wavPcm16(wav(44100, [0]))).toThrow(/16 kHz/);
  expect(() => wavPcm16(new Uint8Array(8))).toThrow(/not a WAV/);
});
