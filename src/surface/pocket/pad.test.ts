import { expect, test } from "bun:test";
import { idlePad, padCaption, padStep, PAD_TIMING, type PadEvent, type PadGesture } from "./pad.ts";

/** Runs events in order, ticking every timer that falls due before the next event. */
function gestures(events: PadEvent[]): PadGesture[] {
  let pad = idlePad;
  let wakeAt: number | null = null;
  const out: PadGesture[] = [];
  const apply = (e: PadEvent) => {
    const step = padStep(pad, e);
    pad = step.pad;
    wakeAt = step.wakeAt;
    out.push(...step.out);
  };
  for (const e of [...events, { kind: "tick", t: 1e9 } as PadEvent]) {
    while (wakeAt !== null && wakeAt <= e.t) apply({ kind: "tick", t: wakeAt });
    apply(e);
  }
  return out;
}

const down = (t: number, y = 100, x = 100): PadEvent => ({ kind: "down", x, y, t });
const move = (t: number, y: number, x = 100): PadEvent => ({ kind: "move", x, y, t });
const up = (t: number): PadEvent => ({ kind: "up", t });

test("a quick press is a tap, sent once the double tap window closes", () => {
  let step = padStep(idlePad, down(0));
  step = padStep(step.pad, up(80));
  expect(step.out).toEqual([]);
  expect(step.wakeAt).toBe(80 + PAD_TIMING.doubleMs);
  expect(padStep(step.pad, { kind: "tick", t: step.wakeAt! }).out).toEqual(["tap"]);
});

test("two quick presses are one double tap, not two taps", () => {
  expect(gestures([down(0), up(60), down(150), up(210)])).toEqual(["double"]);
});

test("two presses farther apart are two taps", () => {
  expect(gestures([down(0), up(60), down(600), up(660)])).toEqual(["tap", "tap"]);
});

test("a press held still is a hold, and letting go ends it", () => {
  expect(gestures([down(0), move(200, 104), up(2000)])).toEqual(["hold.start", "hold.end"]);
});

test("a hold that loses its pointer still ends", () => {
  expect(gestures([down(0), { kind: "cancel", t: 900 }])).toEqual(["hold.start", "hold.end"]);
});

test("a finger moving up is next, down is previous, and one swipe is one step", () => {
  expect(gestures([down(0, 200), move(40, 170), move(60, 60), up(90)])).toEqual(["next"]);
  expect(gestures([down(0, 100), move(40, 140), up(70)])).toEqual(["previous"]);
});

test("a sideways drag is not a swipe", () => {
  expect(gestures([down(0, 100, 100), move(40, 130, 200), up(70)])).toEqual(["tap"]);
});

test("a swipe right after a tap sends the tap first", () => {
  expect(gestures([down(0), up(50), down(120, 200), move(150, 150), up(170)])).toEqual(["tap", "next"]);
});

test("the pad's caption offers a hold only while pocket's hold answer is yes, else the Mic and the Talk rows", () => {
  expect(padCaption(true)).toContain("hold to talk");
  expect(padCaption(false)).not.toMatch(/hold/i);
  expect(padCaption(false)).toContain("Talk");
});
