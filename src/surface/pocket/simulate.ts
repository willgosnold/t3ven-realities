// Pocket's Simulate group: make pocket behave like the bad case of a hardware guess, so the
// operator feels the fallback paths on the phone before the glasses exist. Apart from the app's
// hardware answers: both can be on at once. Pure.
import type { Gesture } from "../profile.ts";
import type { PadGesture } from "./pad.ts";

export interface Simulate {
  /**
   * Each swipe step arrives as a burst of scroll events, and the firmware sends a scroll after
   * each page lands, as other apps report of the glasses (`BURST`).
   */
  bursts: boolean;
  /** The pad and the keys send no holds, as when the glasses keep a plain hold for the system menu. */
  dropHolds: boolean;
  /** A hold starts but its release never arrives. */
  dropReleases: boolean;
  /** Each page rebuild blanks the screen, then shows the page this many ms later. */
  rebuildMs: number;
  /** Each text update shows this many ms late. */
  updateMs: number;
}

export const NO_SIMULATE: Simulate = { bursts: false, dropHolds: false, dropReleases: false, rebuildMs: 0, updateMs: 0 };

/**
 * The bad case of a swipe on the glasses: three events 80 ms apart, and a scroll the firmware
 * sends 30 ms after a page lands. Which way that scroll goes is nobody's report; it is event 1
 * here, so a swipe towards the next line meets it head on.
 */
export const BURST = { events: 3, gapMs: 80, phantomMs: 30, phantomEdge: "top" } as const;

/** The delays the Settings sheet offers, in ms. */
export const SIMULATE_CHOICES = { rebuildMs: [0, 500, 1000, 2000], updateMs: [0, 200, 500, 1000] } as const;

export const SIMULATE_KEY = "t3ven.pocket.simulate.v1";

export function decodeSimulate(raw: string | null): Simulate {
  let v: Record<string, unknown> = {};
  try {
    v = (JSON.parse(raw ?? "{}") ?? {}) as Record<string, unknown>;
  } catch {}
  const ms = (x: unknown, choices: readonly number[]) => (choices.includes(x as number) ? (x as number) : 0);
  return {
    bursts: v.bursts === true,
    dropHolds: v.dropHolds === true,
    dropReleases: v.dropReleases === true,
    rebuildMs: ms(v.rebuildMs, SIMULATE_CHOICES.rebuildMs),
    updateMs: ms(v.updateMs, SIMULATE_CHOICES.updateMs),
  };
}

/** The gestures that get through: the active profile's, less what the simulation drops. */
export function simulatedGestures(gestures: readonly Gesture[], sim: Simulate): readonly Gesture[] {
  return sim.dropHolds ? gestures.filter((g) => g !== "hold") : gestures;
}

/** Whether a pad gesture survives the simulation, before the profile has its say. */
export const survives = (g: PadGesture, sim: Simulate): boolean => !(g === "hold.end" && sim.dropReleases);

/** When each event of a pad gesture arrives, in ms after the first: a swipe step's burst, or the gesture alone. */
export const echoesOf = (g: PadGesture, sim: Simulate): number[] =>
  sim.bursts && (g === "next" || g === "previous") ? Array.from({ length: BURST.events }, (_, i) => i * BURST.gapMs) : [0];

/** The scroll the firmware sends after a page lands, or null when bursts are off. */
export const phantomOf = (sim: Simulate): { ms: number; edge: "top" | "bottom" } | null => (sim.bursts ? { ms: BURST.phantomMs, edge: BURST.phantomEdge } : null);

/** How late a paint shows: a rebuild by `rebuildMs`, a text update by `updateMs`. */
export const delayOf = (call: "rebuild" | "upgrade", sim: Simulate): number => (call === "rebuild" ? sim.rebuildMs : sim.updateMs);
