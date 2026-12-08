// What a device can show and sense, as data. Layout and the kernel read the active profile and
// nothing else, so a device, or an answer to a guess about one, is a profile and never a code
// change. Pure: no imports.

/** The gestures the app understands. A surface sends only the ones its active profile lists. */
export type Gesture = "double" | "hold" | "scroll" | "tap";

/**
 * One answer per hardware guess the app can act on (docs/ASSUMPTIONS.md). True: the optimistic
 * answer holds. The operator sets them on the phone page, or the first-day check does.
 */
export interface Hardware {
  /** The font draws accents and typographic punctuation. False: all text folds to ASCII. */
  readonly glyphs: boolean;
  /** A plain hold reaches the app. False: the surface drops holds, and talk goes by rows. */
  readonly hold: boolean;
  /** `textColor` levels look different. False: every line is drawn at one level. */
  readonly levels: boolean;
  /** A page rebuild is quick. False: a rebuild that only data asked for is held back. */
  readonly rebuild: boolean;
  /** The release after a hold arrives. False: recording never waits on it; a tap or silence ends it. */
  readonly release: boolean;
  /** An in-place text update is quick. False: tickers and words while speaking repaint less often. */
  readonly update: boolean;
}

export type HardwareKey = keyof Hardware;

/** Alphabetical, the order the phone lists them in. */
export const HARDWARE_KEYS: readonly HardwareKey[] = ["glyphs", "hold", "levels", "rebuild", "release", "update"];

/**
 * What the app assumes until the operator answers: every guess pessimistic, so a wrong guess costs
 * a nicer path left unused, never a broken one. The first-day check sets the truth in a minute.
 */
export const DEFAULT_HARDWARE: Hardware = { glyphs: false, hold: false, levels: false, rebuild: false, release: false, update: false };

/** Everything optimistic: the first-day check paints with it, so it can see what really arrives. */
export const PROBE_HARDWARE: Hardware = { glyphs: true, hold: true, levels: true, rebuild: true, release: true, update: true };

export interface Profile {
  readonly name: string;
  /** The drawing area in px. */
  readonly screen: { readonly w: number; readonly h: number };
  readonly text: {
    /** Bytes in a text container on create or rebuild. */
    readonly createBytes: number;
    /** Bytes in a text container on an in-place update. */
    readonly upgradeBytes: number;
    /** Px from one wrapped line to the next. */
    readonly lineH: number;
  };
  readonly list: {
    readonly items: number;
    readonly itemBytes: number;
    /** Px per row, as the firmware draws them. */
    readonly rowH: number;
  };
  /** Advance width in px of each ASCII char from 32 to 126, in order. */
  readonly advance: readonly number[];
  /** The gestures the device can send. `gesturesOf` takes away what the hardware answers rule out. */
  readonly gestures: readonly Gesture[];
  readonly hardware: Hardware;
}

/** The device with the operator's answers applied. */
export const withHardware = (profile: Profile, hardware: Hardware): Profile => ({ ...profile, hardware });

/** The gestures a surface sends under this profile. */
export const gesturesOf = (profile: Profile): readonly Gesture[] =>
  profile.hardware.hold ? profile.gestures : profile.gestures.filter((g) => g !== "hold");

/** A stored or sent record, with every field that is not a boolean taken from `fallback`. */
export function decodeHardware(raw: unknown, fallback: Hardware = DEFAULT_HARDWARE): Hardware {
  const v = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  const pick = (k: HardwareKey) => (typeof v[k] === "boolean" ? (v[k] as boolean) : fallback[k]);
  return { glyphs: pick("glyphs"), hold: pick("hold"), levels: pick("levels"), rebuild: pick("rebuild"), release: pick("release"), update: pick("update") };
}

/**
 * Even Realities G2, SDK 0.0.16 and simulator 0.9.5. At 1000 bytes in a text container the
 * simulator rejects the page and the bridge call never settles. Advances are from
 * @evenrealities/pretext 0.1.4 (getAdvW / 16); kerning only narrows text, so sums are an upper
 * bound. The hardware answers start at the defaults until the first-day check runs.
 */
export const G2: Profile = {
  name: "g2",
  screen: { w: 576, h: 288 },
  text: { createBytes: 999, upgradeBytes: 2000, lineH: 27 },
  list: { items: 20, itemBytes: 63, rowH: 40 },
  advance: [
    5, 4, 6, 15, 13, 14, 16, 4, 7, 7, 8, 10, 5, 10, 5, 8, 12, 8, 12, 12, 13, 12, 12, 13, 12, 12, 4, 5, 10, 10, 10, 12,
    17, 14, 12, 12, 12, 11, 11, 12, 12, 6, 9, 12, 10, 16, 12, 12, 12, 12, 12, 12, 12, 12, 14, 16, 14, 14, 13, 7, 8, 7,
    10, 9, 0, 12, 11, 11, 11, 11, 10, 11, 11, 4, 7, 10, 4, 16, 11, 11, 11, 11, 8, 11, 8, 12, 12, 16, 12, 12, 10, 9, 4,
    9, 16,
  ],
  gestures: ["double", "hold", "scroll", "tap"],
  hardware: DEFAULT_HARDWARE,
};
