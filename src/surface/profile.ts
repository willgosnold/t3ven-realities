// What a device can show and sense, as data. Layout reads these numbers and nothing else, so a
// device, or a pessimistic guess about one, is a profile and never a code change. Pure: no imports.

/** The gestures the app understands. A surface sends only the ones its profile lists. */
export type Gesture = "double" | "hold" | "scroll" | "tap";

/**
 * Answers to the guesses about the hardware the app acts on (docs/ASSUMPTIONS.md). True: the
 * optimistic answer holds. Each starts pessimistic.
 */
export interface Hardware {
  /** A page rebuild is quick. False: menus paint as text, so showing and moving one is a text update. */
  readonly rebuild: boolean;
}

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
  readonly gestures: readonly Gesture[];
  readonly hardware: Hardware;
}

/**
 * Even Realities G2, SDK 0.0.16 and simulator 0.9.5. At 1000 bytes in a text container the
 * simulator rejects the page and the bridge call never settles. Advances are from
 * @evenrealities/pretext 0.1.4 (getAdvW / 16); kerning only narrows text, so sums are an upper
 * bound. Whether a plain hold reaches the app on hardware is unverified (docs/ASSUMPTIONS.md).
 * Rebuilds count as slow until the operator says otherwise, so menus paint as text: a rebuild is
 * the call that flickers, and text menus need nothing of the hardware that swiping Now's cards
 * does not already need (docs/ASSUMPTIONS.md).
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
  hardware: { rebuild: false },
};
