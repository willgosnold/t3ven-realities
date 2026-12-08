import { expect, test } from "bun:test";
import { FRAME_SAMPLES, pcm16k } from "./pcm.ts";

const sine = (rate: number, seconds: number, hz = 440, amp = 0.5) =>
  Float32Array.from({ length: Math.round(rate * seconds) }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / rate));

const samples = (frames: Uint8Array[]) => frames.flatMap((f) => [...new Int16Array(f.buffer, f.byteOffset, f.byteLength / 2)]);

test.each([48_000, 44_100, 16_000])("one second at %i Hz is ten 100 ms frames of 16 kHz s16le", (rate) => {
  const frames = pcm16k(rate)(sine(rate, 1));
  expect(frames).toHaveLength(10);
  expect(frames.every((f) => f.byteLength === FRAME_SAMPLES * 2)).toBe(true);
  const peak = Math.max(...samples(frames).map(Math.abs));
  expect(peak / 0x7fff).toBeGreaterThan(0.45);
  expect(peak / 0x7fff).toBeLessThan(0.51);
});

test("how the input is cut into chunks does not change the output", () => {
  const input = sine(44_100, 0.5);
  const whole = samples(pcm16k(44_100)(input));
  const feed = pcm16k(44_100);
  const pieces: Uint8Array[] = [];
  for (let i = 0; i < input.length; i += 4096) pieces.push(...feed(input.subarray(i, i + 4096)));
  expect(samples(pieces)).toEqual(whole);
});

test("full scale stays in range", () => {
  const frames = pcm16k(48_000)(new Float32Array(4800).fill(1.5));
  expect(new Set(samples(frames))).toEqual(new Set([0x7fff]));
});
