// The spotter alone, with a scripted engine: its detector hears any non-zero chunk as speech and
// ends a stretch after three silent chunks; its partial says whatever the script says for the
// audio it was given, so a test decides what each stretch "says".
import { expect, test } from "bun:test";
import type { SpeechState } from "./serve.ts";
import { spotter, type Spotter } from "./wake.ts";

const CHUNK = 1600; // 100 ms
const loud = () => new Float32Array(CHUNK).fill(0.1);
const quiet = () => new Float32Array(CHUNK);

function speechEnd() {
  let heard = false;
  let silent = 0;
  return {
    push(s: Float32Array): SpeechState {
      const q = s.every((v) => v === 0);
      silent = q ? silent + 1 : 0;
      heard ||= !q;
      return !heard ? "waiting" : silent >= 3 ? "ended" : "speaking";
    },
  };
}

/** Feeds chunks, decoding whenever the spotter asks, with `say(seconds, careful)` as the decode. */
async function feed(s: Spotter, chunks: Float32Array[], say: (seconds: number, careful: boolean) => string) {
  const decoded: number[] = [];
  const careful: number[] = [];
  for (const c of chunks) {
    s.hear(c);
    const due = s.due();
    if (!due) continue;
    (due.careful ? careful : decoded).push(due.audio.length);
    const woke = s.heard(say(due.audio.length / 16000, due.careful));
    if (woke) return { woke, decoded, careful };
  }
  return { woke: null, decoded, careful };
}

const make = () => spotter({ engine: { speechEnd }, phrases: ["Hey T-3PO", "T-3PO"], partialEveryMs: 300, windowMs: 3000 });

test("a stretch that starts with the name wakes, with its audio from before the first word", async () => {
  const s = make();
  const chunks = [...Array(5)].map(quiet).concat([...Array(10)].map(loud));
  const { woke } = await feed(s, chunks, (sec) => (sec < 0.9 ? "hey" : "Hey T-3PO, start a thread"));
  expect(woke).not.toBeNull();
  expect(woke!.text).toBe("Hey T-3PO, start a thread");
  // The 800 ms lead before speech is kept, so the name's first sound is not cut.
  expect(woke!.audio.length).toBeGreaterThan(9 * CHUNK);
});

test("a stretch without the name is dismissed once its first words are out, and the next stretch is heard fresh", async () => {
  const s = make();
  const talk = [...Array(40)].map(loud);
  const { woke, decoded, careful } = await feed(s, talk, () => "so the build is green again today");
  expect(woke).toBeNull();
  // Decodes stop once the window has passed, after one careful read: the rest of the stretch costs only the detector.
  expect(decoded.length).toBeLessThan(15);
  expect(careful).toHaveLength(1);
  expect(s.held()).toBe(0);
  const next = await feed(s, [...Array(3)].map(quiet).concat([...Array(6)].map(loud)), () => "T-3PO, what is running?");
  expect(next.woke?.text).toBe("T-3PO, what is running?");
});

test("a short stretch is read whole when it ends, so a bare 'T-3PO.' still wakes", async () => {
  const s = make();
  const { woke } = await feed(s, [...Array(2)].map(loud).concat([...Array(4)].map(quiet)), (sec) => (sec > 0.25 ? "T-3PO." : ""));
  expect(woke?.text).toBe("T-3PO.");
});

test("silence holds no more than the lead, and an unaddressed stretch leaves nothing behind", async () => {
  const s = make();
  await feed(s, [...Array(100)].map(quiet), () => "never asked");
  expect(s.held()).toBeLessThanOrEqual(8 * CHUNK + CHUNK);
  await feed(s, [...Array(6)].map(loud).concat([...Array(4)].map(quiet)), () => "okay");
  expect(s.held()).toBeLessThanOrEqual(8 * CHUNK + CHUNK);
});

test("when the quick words never carry the name, one careful read of the stretch's start still can", async () => {
  const s = make();
  const { woke, careful } = await feed(s, [...Array(40)].map(loud), (_sec, slow) => (slow ? "Hey T-3PO. Start a new thread" : "83 p.o. Start a new thread"));
  expect(woke?.text).toBe("Hey T-3PO. Start a new thread");
  expect(careful).toEqual([30 * CHUNK]);
});

test("a name later in the stretch never wakes", async () => {
  const s = make();
  const { woke } = await feed(s, [...Array(20)].map(loud), () => "tell T-3PO to start the billing work");
  expect(woke).toBeNull();
});
