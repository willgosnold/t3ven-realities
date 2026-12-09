// What a device can show and sense, as data. Layout and the kernel read the active profile and
// nothing else, so a device, or an answer to a guess about one, is a profile and never a code
// change. Pure: no imports.

/** The gestures the app understands. */
export type Gesture = "double" | "hold" | "scroll" | "tap";

/**
 * One answer per hardware guess the app can act on (docs/ASSUMPTIONS.md). True: the optimistic
 * answer holds. Each surface's profile starts with its own answers; the operator changes them on
 * the phone page, or the first-day check does. An answer never gates an event that arrives: a hold
 * that reaches the app always talks, and a release that arrives always ends a held take.
 */
export interface Hardware {
  /** The font draws accents and typographic punctuation. False: all text folds to ASCII. */
  readonly glyphs: boolean;
  /**
   * A plain hold reaches the app. False: no copy offers a hold (the phone's Rest after row,
   * pocket's pad), and each points at the `Talk` rows. No glasses hint offers one either way.
   * Holds that arrive always talk.
   */
  readonly hold: boolean;
  /** `textColor` levels look different. False: every line is drawn at one level. */
  readonly levels: boolean;
  /**
   * The mic can stay open, and audio keeps coming, while the display is awake. False: the app
   * opens the mic only for a take, and never listens for T-3PO's name by itself (docs/WAKE.md).
   */
  readonly openMic: boolean;
  /** A page rebuild is quick. False: a rebuild that only data asked for is held back. */
  readonly rebuild: boolean;
  /** The release after a hold arrives. Read for the hint: `Let go when done`, else `Tap when done`. */
  readonly release: boolean;
  /**
   * `SCROLL_BOTTOM_EVENT` is the swipe towards the next row or card, as Even's docs say. False:
   * the app turns the two round before the loop sees them. A firmware list moves its own
   * highlight, and no answer turns that round.
   */
  readonly swipeNext: boolean;
  /**
   * A long swipe sends more scroll events than a short one, so every event of a burst is a step
   * and a long swipe moves several rows or cards. False: a burst is one step (`settle`).
   */
  readonly swipeSteps: boolean;
  /** An in-place text update is quick. False: tickers and words while speaking repaint less often. */
  readonly update: boolean;
}

export type HardwareKey = keyof Hardware;

/** Alphabetical, the order the phone lists them in. */
export const HARDWARE_KEYS: readonly HardwareKey[] = ["glyphs", "hold", "levels", "openMic", "rebuild", "release", "swipeNext", "swipeSteps", "update"];

/**
 * Everything optimistic: the first-day check paints with it, so it can see what really arrives.
 * Its gestures skip `settle` as well, so the swipe step counts every event the glasses send.
 */
export const PROBE_HARDWARE: Hardware = { glyphs: true, hold: true, levels: true, openMic: true, rebuild: true, release: true, swipeNext: true, swipeSteps: true, update: true };

/**
 * How a menu's rows paint. `list`: a firmware list, which moves its own highlight but costs a
 * page rebuild to open, close or change. `text`: lines in the page's text body with a cursor the
 * app moves, so opening, closing and moving are text updates in place.
 */
export type Menus = "list" | "text";

/** Lists when rebuilds are quick, text otherwise. */
export const menusOf = (profile: Profile): Menus => (profile.hardware.rebuild ? "list" : "text");

/** The profile with menus painted as `menus`, by the rebuild answer that chooses them. */
export const withMenus = (profile: Profile, menus: Menus): Profile => ({ ...profile, hardware: { ...profile.hardware, rebuild: menus === "list" } });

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
  /**
   * The gestures the device can send. A description, not a filter: `settle` drops only repeats,
   * and only pocket's Simulate drops one from this list.
   */
  readonly gestures: readonly Gesture[];
  /** The answers the device starts with, before the operator or the first-day check sets any. */
  readonly hardware: Hardware;
}

/** The device with the operator's answers applied. */
export const withHardware = (profile: Profile, hardware: Hardware): Profile => ({ ...profile, hardware });

/** A stored or sent record, with every field that is not a boolean taken from `fallback`. */
export function decodeHardware(raw: unknown, fallback: Hardware): Hardware {
  const v = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  const pick = (k: HardwareKey) => (typeof v[k] === "boolean" ? (v[k] as boolean) : fallback[k]);
  return {
    glyphs: pick("glyphs"), hold: pick("hold"), levels: pick("levels"), openMic: pick("openMic"), rebuild: pick("rebuild"),
    release: pick("release"), swipeNext: pick("swipeNext"), swipeSteps: pick("swipeSteps"), update: pick("update"),
  };
}

/**
 * Even Realities G2, SDK 0.0.16 and simulator 0.9.5. At 1000 bytes in a text container the
 * simulator rejects the page and the bridge call never settles. Advances are from
 * @evenrealities/pretext 0.1.4 (getAdvW / 16); kerning only narrows text, so sums are an upper
 * bound. The answers start pessimistic only where a wrong optimistic guess costs something: slow
 * rebuilds and text updates would stutter at full pace (so menus paint as text, `menusOf`), dim
 * text may wash out, and a missing glyph leaves a gap. A hold or a release that never comes costs
 * nothing, so those start true. A burst of scroll events is one step until the check finds that a
 * long swipe sends more than a short one: four apps built on the glasses collapse bursts as noise.
 * The swipe Even calls down is next until the check finds otherwise.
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
  hardware: { glyphs: false, hold: true, levels: false, openMic: false, rebuild: false, release: true, swipeNext: true, swipeSteps: false, update: false },
};

/**
 * The glasses' mic, on the Even bridge: an `audioControl(true)` sooner than this after an
 * `audioControl(false)` returned can leave the old capture running beside the new one. Simulator
 * 0.9.5, `labs/mic-toggle.html`: 0 ms leaked 6 of 6 times, 30 ms 3 of 5, 100 ms and more 0 of 25.
 * Unverified on glasses (docs/ASSUMPTIONS.md).
 */
export const MIC_SETTLE_MS = 300;

/**
 * How the glasses' gestures settle (`src/surface/settle.ts`). Each is another app's, read in its
 * code and unverified by us (docs/research/g2-gotchas.md, What other apps guard against).
 */
export interface SettleWindows {
  phantomMs: number;
  burstMs: number;
  releaseClickMs: number;
}

export const SETTLE: SettleWindows = {
  /**
   * A scroll this soon after our own page write, that does not carry on a swipe, is the firmware
   * reporting a boundary, not the operator: greenfield-inc/Pane and sousyllc/glancecode, 120 ms.
   */
  phantomMs: 120,
  /**
   * Scrolls the same way, each this soon after the one before, are one swipe: greenfield-inc/Pane
   * and steventsvik/Tellurion, 300 ms. The first-day check groups raw events by the same gap.
   */
  burstMs: 300,
  /** The release of a hold can also arrive as a click this soon after it: greenfield-inc/Pane, 500 ms. */
  releaseClickMs: 500,
};

/**
 * The windows where no firmware sits between the finger and the app, as in pocket: nothing sends
 * a phantom scroll or a stray click there, so none of the operator's gestures is dropped for one.
 * A burst is still one swipe, worth what `swipeSteps` says.
 */
export const SETTLE_DIRECT: SettleWindows = { ...SETTLE, phantomMs: -1, releaseClickMs: -1 };

/**
 * Pocket: the G2's screen and font in a browser we control, so its answers are facts. Holds and
 * releases arrive, the painter draws every brightness level and every glyph the system font has,
 * and a canvas paint is quick, so menus are lists: a boxed highlight is the clearer pointer on a
 * phone, and a rebuild costs nothing there. Its pad steps again as a swipe drags on, so a long
 * swipe moves further. Its Simulate group makes it worse on purpose.
 */
export const POCKET: Profile = {
  ...G2,
  name: "pocket",
  hardware: { glyphs: true, hold: true, levels: true, openMic: true, rebuild: true, release: true, swipeNext: true, swipeSteps: true, update: true },
};
