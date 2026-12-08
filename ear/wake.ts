// Spotting: the ear listening for a wake phrase while the display is awake and no take runs.
// Silero splits the audio into stretches of speech, Moonshine reads each stretch's first words,
// and the router (src/voice/address.ts) decides. A stretch that starts with a wake phrase becomes
// an ordinary take for T-3PO, its audio from just before its first word. Any other stretch is
// dropped once its first words are out: its audio and text are never kept, sent, logged or
// corrected. Pure bookkeeping; the caller runs the decodes, so the service and the bench share it.
import { addressOf } from "../src/voice/address.ts";
import { SAMPLE_RATE } from "../src/voice/protocol.ts";
import type { Engine } from "./serve.ts";

/** Audio kept before the detector first hears speech, which it notices late. As in a take. */
export const LEAD_MS = 800;
/** Read a stretch's words this often while it grows. */
export const SPOT_EVERY_MS = 300;
/** A stretch whose first this-many ms (lead included) carry no address is dropped. */
export const SPOT_WINDOW_MS = 3_000;

export interface Woke {
  /** The words that carried the address, as the quick decode wrote them. */
  text: string;
  /** The stretch's audio so far, from just before its first word. */
  audio: Float32Array;
  /** The stretch had already ended in silence. */
  ended: boolean;
  /** The stretch's own end-of-speech detector, to carry on with in the take. */
  detector: ReturnType<Engine["speechEnd"]>;
}

export interface Spotter {
  hear(chunk: Float32Array): void;
  /** Audio to read now, when a decode is due. The caller hands the decode's text to `heard`. */
  due(): Float32Array | null;
  /** The text of the last `due` audio. An address wakes; the spotter starts over either way. */
  heard(text: string): Woke | null;
  /** Samples held now. Never more than the lead outside a stretch being read. */
  held(): number;
}

const samplesIn = (ms: number) => (ms * SAMPLE_RATE) / 1000;

export function spotter(o: { engine: Pick<Engine, "speechEnd">; phrases: readonly string[]; partialEveryMs?: number; windowMs?: number }): Spotter {
  const every = samplesIn(o.partialEveryMs ?? SPOT_EVERY_MS);
  const window = samplesIn(o.windowMs ?? SPOT_WINDOW_MS);
  const lead = samplesIn(LEAD_MS);
  let detector = o.engine.speechEnd();
  let chunks: Float32Array[] = [];
  let held = 0;
  /** Samples held from the stretch's start: speech, with its lead. Null outside a stretch. */
  let speaking = false;
  let sinceRead = 0;
  let reading = false;
  let lastRead = 0;
  /** The stretch's first words carried no address: drop it until it ends. */
  let dropped = false;
  let ended = false;
  let readWhole = false;

  const reset = () => {
    detector = o.engine.speechEnd();
    chunks = [];
    held = 0;
    speaking = reading = dropped = ended = readWhole = false;
    sinceRead = lastRead = 0;
  };
  const whole = () => {
    const out = new Float32Array(held);
    let at = 0;
    for (const c of chunks) {
      out.set(c, at);
      at += c.length;
    }
    return out;
  };
  /** Outside a stretch only the lead is kept. */
  const trim = () => {
    while (chunks.length > 1 && held - chunks[0]!.length >= lead) held -= chunks.shift()!.length;
  };

  return {
    hear(chunk) {
      const state = detector.push(chunk);
      if (dropped) {
        if (state === "ended") reset();
        return;
      }
      chunks.push(chunk);
      held += chunk.length;
      if (!speaking) {
        if (state === "waiting") return trim();
        speaking = true;
        trim();
      }
      sinceRead += chunk.length;
      if (state === "ended") ended = true;
    },
    due() {
      if (!speaking || reading || dropped) return null;
      if (ended ? readWhole : sinceRead < every) return null;
      if (ended) readWhole = true;
      reading = true;
      sinceRead = 0;
      lastRead = held;
      return whole();
    },
    heard(text) {
      reading = false;
      if (addressOf(text, o.phrases).to === "t3po") {
        const woke: Woke = { text, audio: whole(), ended, detector };
        reset();
        return woke;
      }
      if (ended) {
        // A stretch that ended while it was read gets one more read, of all of it.
        if (!readWhole) return null;
        reset();
      } else if (lastRead >= window) {
        dropped = true;
        chunks = [];
        held = 0;
      }
      return null;
    },
    held: () => held,
  };
}
