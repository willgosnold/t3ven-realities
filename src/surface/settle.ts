// Gestures settle here before the loop sees them. Other apps built on the glasses report that one
// swipe can arrive as several scroll events, that a page write can make the firmware report a
// scroll, and that the release of a hold can also arrive as a click (SETTLE in ./profile.ts).
// This drops those repeats and turns swipes round where the hardware answers say so. It never
// makes a gesture up. Pure: the caller passes the time and when it last wrote a page.
import type { Msg } from "../hud/state.ts";
import { SETTLE, type Hardware, type SettleWindows } from "./profile.ts";

type Edge = "top" | "bottom";

/** What settling remembers from one gesture to the next. */
export interface Settled {
  /** The last scroll that was part of a swipe, by the edge the device sent. Null after any other gesture. */
  swipe: { edge: Edge; at: number } | null;
  /** When the last hold ended, until a click uses it up or comes too late for it. */
  releasedAt: number | null;
}

export const UNSETTLED: Settled = { swipe: null, releasedAt: null };

/** The time now, and when the surface was last given a page or last confirmed one, in ms on one clock. */
export interface When {
  now: number;
  wroteAt: number;
}

export interface Settling {
  settled: Settled;
  /** The gesture for the loop, or null when it was a repeat. */
  msg: Msg | null;
}

const FLIP: Record<Edge, Edge> = { top: "bottom", bottom: "top" };

/**
 * One gesture from the surface. A scroll the same way as the one before, within `burstMs` of it,
 * carries on that swipe: with `swipeSteps` it is another step, without it nothing. A scroll that
 * starts a swipe within `phantomMs` of a page write is dropped as the firmware's. A click within
 * `releaseClickMs` of a hold's release is dropped, once. With `swipeNext` off the edges swap.
 */
export function settle(s: Settled, msg: Msg, when: When, hardware: Pick<Hardware, "swipeNext" | "swipeSteps">, windows: SettleWindows = SETTLE): Settling {
  switch (msg.type) {
    case "scroll": {
      const carries = s.swipe !== null && s.swipe.edge === msg.edge && when.now - s.swipe.at <= windows.burstMs;
      if (!carries && when.now - when.wroteAt <= windows.phantomMs) return { settled: s, msg: null };
      const settled = { ...s, swipe: { edge: msg.edge, at: when.now } };
      if (carries && !hardware.swipeSteps) return { settled, msg: null };
      return { settled, msg: hardware.swipeNext ? msg : { ...msg, edge: FLIP[msg.edge] } };
    }
    case "hold.end":
      return { settled: { swipe: null, releasedAt: when.now }, msg };
    case "tap": {
      const stray = s.releasedAt !== null && when.now - s.releasedAt <= windows.releaseClickMs;
      return { settled: { swipe: null, releasedAt: null }, msg: stray ? null : msg };
    }
    default:
      return { settled: { ...s, swipe: null }, msg };
  }
}
