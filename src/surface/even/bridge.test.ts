import { expect, test } from "bun:test";
import { MIC_SETTLE_MS } from "../profile.ts";
import { createBridgeQueue, micControl, type Clock } from "./bridge.ts";

/** A virtual clock: sleeping moves it on. */
function virtualClock(): Clock & { advance(ms: number): void } {
  let t = 0;
  return { now: () => t, sleep: async (ms) => void (t += Math.max(0, ms)), advance: (ms) => void (t += ms) };
}

/**
 * The simulator's mic as measured with labs/mic-toggle.html: an off stops the capture 100 ms after
 * it returns, unless an on comes first, which starts a new capture beside the old one. Both feed
 * the app, so the ear hears two streams' frames interleaved and no recogniser reads the name.
 */
function simulator(clock: Clock) {
  let captures = 0;
  let stopAt: number | null = null;
  const calls: boolean[] = [];
  const settle = () => {
    if (stopAt !== null && clock.now() >= stopAt) [captures, stopAt] = [0, null];
  };
  return {
    calls,
    captures: () => (settle(), captures),
    control: async (on: boolean) => {
      settle();
      calls.push(on);
      if (!on) {
        if (captures) stopAt = clock.now() + 100;
      } else if (stopAt !== null) {
        stopAt = null;
        captures++;
      } else captures ||= 1;
      return true;
    },
  };
}

function setup() {
  const clock = virtualClock();
  const sim = simulator(clock);
  return { clock, sim, mic: micControl(createBridgeQueue(), sim.control, MIC_SETTLE_MS, clock) };
}

// A take the ear woke ends, its mic goes off, and the name is listened for again: in the same tick
// when a double tap cancels it, 30 to 170 ms later in the open-ear journey after a tap sends it,
// and later than that when the operator takes their time.
for (const gap of [0, 30, 77, 169, 400]) {
  test(`listening again ${gap} ms after a take leaves one capture running`, async () => {
    const { clock, sim, mic } = setup();
    await mic(true);
    const off = mic(false);
    if (gap) {
      await off;
      clock.advance(gap);
    }
    expect(await mic(true)).toBe(true);
    clock.advance(1000);
    expect(sim.captures()).toBe(1);
  });
}

test("an off that an on overtakes is never sent: the mic stays on", async () => {
  const { sim, mic } = setup();
  await mic(true);
  void mic(false);
  await mic(true);
  expect(sim.calls).toEqual([true]);
});

test("a mic turned off goes off, and an on long after it is not held back", async () => {
  const { clock, sim, mic } = setup();
  await mic(true);
  await mic(false);
  clock.advance(1000);
  expect(sim.captures()).toBe(0);
  const before = clock.now();
  await mic(true);
  expect(clock.now()).toBe(before);
  expect(sim.calls).toEqual([true, false, true]);
});
