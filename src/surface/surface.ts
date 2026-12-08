// The port between the app and a device. `startApp` gets one Surface and knows nothing else
// about where it runs: the Even adapter (./even) drives the glasses through the Even Hub SDK, and
// pocket (./pocket) draws the same containers in any browser.
import type { Store } from "../config/session.ts";
import type { Page } from "../hud/page.ts";
import type { Msg } from "../hud/state.ts";
import type { Profile } from "./profile.ts";

export interface Port<T> {
  subscribe(fn: (value: T) => void): () => void;
  emit(value: T): void;
}

function port<T>(): Port<T> {
  const subs = new Set<(value: T) => void>();
  return {
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    emit: (value) => subs.forEach((fn) => fn(value)),
  };
}

export interface Imu {
  x: number;
  y: number;
  z: number;
}

/** High-rate input that bypasses the loop. Mic frames are 16 kHz signed 16-bit little-endian mono PCM. */
export interface Streams {
  audio: Port<Uint8Array>;
  imu: Port<Imu>;
}

export const createStreams = (): Streams => ({ audio: port(), imu: port() });

export interface SurfaceEvents {
  /** A gesture, already resolved against the page that was shown when it happened. */
  input(msg: Msg): void;
  /** The device brought the app back to the foreground. */
  wake(why: string): void;
}

export interface Surface {
  /** What the device can show and sense. */
  readonly profile: Profile;
  /** Where the session, the settings and the screen stack live between launches. */
  readonly store: Store;
  readonly streams: Streams;
  /** Shows the page. Returns at once; the surface sends the cheapest update it can. */
  paint(page: Page): void;
  /** Starts sending input. Call once. */
  listen(events: SurfaceEvents): void;
  /** Opens or closes the mic. Frames arrive on `streams.audio`. Resolves false when the device refuses. */
  mic(on: boolean): Promise<boolean>;
  /** Leaves the app, as a double tap on the root asks. */
  exit(): void;
}
