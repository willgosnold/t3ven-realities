// Pocket's Simulate group: make pocket behave like the bad case of a hardware guess, so the
// operator feels the fallback paths on the phone before the glasses exist. Apart from the app's
// hardware answers: both can be on at once. Pure.
import type { Gesture } from "../profile.ts";
import type { PadGesture } from "./pad.ts";

export interface Simulate {
  /** The pad and the keys send no holds, as when the glasses keep a plain hold for the system menu. */
  dropHolds: boolean;
  /** A hold starts but its release never arrives. */
  dropReleases: boolean;
  /** Each page rebuild blanks the screen, then shows the page this many ms later. */
  rebuildMs: number;
  /** Each text update shows this many ms late. */
  updateMs: number;
}

export const NO_SIMULATE: Simulate = { dropHolds: false, dropReleases: false, rebuildMs: 0, updateMs: 0 };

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

/** How late a paint shows: a rebuild by `rebuildMs`, a text update by `updateMs`. */
export const delayOf = (call: "rebuild" | "upgrade", sim: Simulate): number => (call === "rebuild" ? sim.rebuildMs : sim.updateMs);
