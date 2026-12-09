// Calls to the Even app bridge. One flaky Bluetooth hop can hang a call for about 30 s, and
// concurrent paint and storage calls can drop the connection, so every call waits its turn in
// one queue and gives up after a deadline.
import type { EvenAppBridge } from "@evenrealities/even_hub_sdk";

const BRIDGE_TIMEOUT_MS = 3000;

/** Runs tasks one at a time, in the order they arrive. A failed task does not stop the next. */
export type Serial = <T>(task: () => Promise<T>) => Promise<T>;

export function createBridgeQueue(): Serial {
  let tail: Promise<unknown> = Promise.resolve();
  return (task) => {
    const result = tail.then(task);
    tail = result.catch(() => {});
    return result;
  };
}

export function deadline<T>(call: Promise<T>, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} timed out`)), BRIDGE_TIMEOUT_MS);
  });
  return Promise.race([call, timeout]).finally(() => clearTimeout(timer));
}

/** The bridge's storage, on the same queue as painting. */
export function queuedStorage(bridge: EvenAppBridge, serial: Serial) {
  return {
    getLocalStorage: (key: string) => serial(() => deadline(bridge.getLocalStorage(key), "storage read")),
    setLocalStorage: (key: string, value: string) => serial(() => deadline(bridge.setLocalStorage(key, value), "storage write")),
  };
}

export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

const realClock: Clock = { now: () => performance.now(), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) };

/**
 * The glasses' mic, as the app last asked for it. An on that comes too soon after an off can leave
 * the old capture running beside the new one (`MIC_SETTLE_MS`), so an off that an on overtakes
 * before it is sent is never sent, and the mic simply stays on; and an on waits until `settleMs`
 * after the last off returned. The wait holds only the mic's own turn, never the bridge queue.
 */
export function micControl(serial: Serial, control: (on: boolean) => Promise<boolean>, settleMs: number, clock: Clock = realClock): (on: boolean) => Promise<boolean> {
  let wanted = false;
  /** What the glasses last confirmed. Null before the first call and after one that failed: the next is sent. */
  let told: boolean | null = null;
  let offAt = -Infinity;
  let turn: Promise<unknown> = Promise.resolve();

  async function step(): Promise<boolean> {
    const early = offAt + settleMs - clock.now();
    if (wanted && told !== true && early > 0) await clock.sleep(early);
    const on = wanted;
    if (told === on) return true;
    told = null;
    try {
      const ok = await serial(() => control(on));
      told = ok ? on : null;
      return ok;
    } finally {
      if (!on) offAt = clock.now();
    }
  }

  return (on) => {
    wanted = on;
    const result = turn.then(step);
    turn = result.catch(() => {});
    return result;
  };
}
