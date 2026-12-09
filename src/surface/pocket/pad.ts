// The touch pad: pointer events in, glasses gestures out. Pure: the page feeds it events with
// their times and calls `tick` at `wakeAt`, so a test drives it with numbers.

export type PadGesture = "double" | "hold.end" | "hold.start" | "next" | "previous" | "tap";

export interface PadTiming {
  /** A second tap within this many ms makes a double tap. A single tap waits this long. */
  doubleMs: number;
  /** A press held this long without a swipe is a hold. */
  holdMs: number;
  /** Vertical travel that makes a swipe. */
  swipePx: number;
  /** Further travel in the same drag that makes each step after the first. */
  stepPx: number;
}

export const PAD_TIMING: PadTiming = { doubleMs: 250, holdMs: 450, swipePx: 28, stepPx: 80 };

export type PadEvent =
  | { kind: "down"; x: number; y: number; t: number }
  | { kind: "move"; x: number; y: number; t: number }
  | { kind: "up"; t: number }
  /** The pointer left without an up, as when the browser takes over the touch. */
  | { kind: "cancel"; t: number }
  | { kind: "tick"; t: number };

export type Pad =
  | { kind: "idle" }
  /** A finger is down and nothing is decided yet. `afterTap`: a tap waits for this press to make it a double. */
  | { kind: "pressed"; x: number; y: number; t: number; afterTap: boolean }
  | { kind: "holding" }
  /** The press became a swipe. The drag goes on stepping; `y` is where the next step counts from. */
  | { kind: "swiped"; y: number }
  /** One tap, waiting to see whether a second comes. */
  | { kind: "tapped"; t: number };

export interface PadStep {
  pad: Pad;
  out: PadGesture[];
  /** When to call `tick`, or null for no timer. */
  wakeAt: number | null;
}

export const idlePad: Pad = { kind: "idle" };

const at = (pad: Pad, out: PadGesture[] = [], wakeAt: number | null = null): PadStep => ({ pad, out, wakeAt });

/**
 * A swipe that has travelled on from `from` to `y`: a step for every `stepPx`, either way, so a
 * short swipe is one step, a long drag is several, and dragging back steps back.
 */
function dragged(from: number, y: number, stepPx: number, before: PadGesture[] = []): PadStep {
  const n = Math.trunc((y - from) / stepPx);
  const more = Array<PadGesture>(Math.abs(n)).fill(n < 0 ? "next" : "previous");
  return at({ kind: "swiped", y: from + n * stepPx }, [...before, ...more]);
}

export function padStep(pad: Pad, e: PadEvent, timing: PadTiming = PAD_TIMING): PadStep {
  switch (pad.kind) {
    case "idle":
    case "tapped":
      if (e.kind === "down") return at({ kind: "pressed", x: e.x, y: e.y, t: e.t, afterTap: pad.kind === "tapped" }, [], e.t + timing.holdMs);
      if (pad.kind === "tapped" && e.kind === "tick") {
        return e.t >= pad.t + timing.doubleMs ? at(idlePad, ["tap"]) : at(pad, [], pad.t + timing.doubleMs);
      }
      return at(pad, [], pad.kind === "tapped" ? pad.t + timing.doubleMs : null);
    case "pressed": {
      const pending: PadGesture[] = pad.afterTap ? ["tap"] : [];
      if (e.kind === "move") {
        const dy = e.y - pad.y;
        if (Math.abs(dy) >= timing.swipePx && Math.abs(dy) > Math.abs(e.x - pad.x)) {
          return dragged(pad.y + Math.sign(dy) * timing.swipePx, e.y, timing.stepPx, [...pending, dy < 0 ? "next" : "previous"]);
        }
        return at(pad, [], pad.t + timing.holdMs);
      }
      if (e.kind === "tick") {
        return e.t >= pad.t + timing.holdMs ? at({ kind: "holding" }, [...pending, "hold.start"]) : at(pad, [], pad.t + timing.holdMs);
      }
      if (e.kind === "up") return pad.afterTap ? at(idlePad, ["double"]) : at({ kind: "tapped", t: e.t }, [], e.t + timing.doubleMs);
      if (e.kind === "cancel") return at(idlePad, pending);
      return at(pad, [], pad.t + timing.holdMs);
    }
    case "holding":
      return e.kind === "up" || e.kind === "cancel" ? at(idlePad, ["hold.end"]) : at(pad);
    case "swiped":
      if (e.kind === "up" || e.kind === "cancel") return at(idlePad);
      return e.kind === "move" ? dragged(pad.y, e.y, timing.stepPx) : at(pad);
  }
}

/** The pad's caption. It offers a hold only while pocket's hold answer says holds reach the app. */
export const padCaption = (hold: boolean): string =>
  hold ? "Tap · double tap back · swipe · hold to talk" : "Tap · double tap back · swipe · Mic or Talk to talk";
