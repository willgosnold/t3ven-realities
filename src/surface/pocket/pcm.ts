// Browser mic audio to what the glasses send: 16 kHz signed 16-bit little-endian mono, in 100 ms
// frames like the simulator's. Pure.

export const PCM_RATE = 16_000;
/** 100 ms at 16 kHz. */
export const FRAME_SAMPLES = 1600;

/**
 * Returns a function that takes float samples at `rate` and returns the whole frames they
 * complete. Each output sample is the mean of the input samples it covers, a box filter that keeps
 * speech and drops most of what would alias. Leftover input waits for the next call.
 */
export function pcm16k(rate: number, frameSamples = FRAME_SAMPLES): (input: Float32Array) => Uint8Array[] {
  const ratio = rate / PCM_RATE;
  let carry = new Float32Array(0);
  /** Input samples dropped from the front of `carry` so far, and output samples made so far. */
  let dropped = 0;
  let made = 0;
  let frame = new Int16Array(frameSamples);
  let filled = 0;

  return (input) => {
    const buf = new Float32Array(carry.length + input.length);
    buf.set(carry);
    buf.set(input, carry.length);
    const frames: Uint8Array[] = [];
    // Positions come from the absolute sample count, so how the input is cut cannot shift them.
    while ((made + 1) * ratio - dropped <= buf.length) {
      const from = Math.floor(made * ratio) - dropped;
      const to = Math.max(from + 1, Math.floor((made + 1) * ratio) - dropped);
      let sum = 0;
      for (let i = from; i < to; i++) sum += buf[i]!;
      const v = Math.max(-1, Math.min(1, sum / (to - from)));
      frame[filled++] = Math.round(v < 0 ? v * 0x8000 : v * 0x7fff);
      made++;
      if (filled === frameSamples) {
        frames.push(new Uint8Array(frame.buffer));
        frame = new Int16Array(frameSamples);
        filled = 0;
      }
    }
    const used = Math.floor(made * ratio) - dropped;
    carry = buf.slice(used);
    dropped += used;
    return frames;
  };
}
