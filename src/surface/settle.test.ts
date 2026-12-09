import { describe, expect, test } from "bun:test";
import type { Msg } from "../hud/state.ts";
import { G2, POCKET, SETTLE, SETTLE_DIRECT } from "./profile.ts";
import { settle, UNSETTLED } from "./settle.ts";

const down: Msg = { type: "scroll", edge: "bottom" };
const up: Msg = { type: "scroll", edge: "top" };
const tap: Msg = { type: "tap", target: null };
const release: Msg = { type: "hold.end" };

type Answers = { swipeNext: boolean; swipeSteps: boolean };
const G2_START: Answers = G2.hardware;
const STEPS: Answers = { ...G2.hardware, swipeSteps: true };
const TURNED: Answers = { ...G2.hardware, swipeNext: false };

/** What reaches the loop from `events`, each at its time in ms, with pages written at `writes`. */
function through(answers: Answers, events: [number, Msg][], ...writes: number[]): Msg[] {
  let settled = UNSETTLED;
  const out: Msg[] = [];
  for (const [now, msg] of events) {
    const wroteAt = Math.max(-Infinity, ...writes.filter((w) => w <= now));
    const step = settle(settled, msg, { now, wroteAt }, answers);
    settled = step.settled;
    if (step.msg) out.push(step.msg);
  }
  return out;
}

describe("a burst of scrolls", () => {
  const burst: [number, Msg][] = [[0, down], [80, down], [160, down]];

  test("is one step with the G2's starting answers", () => {
    expect(G2_START).toMatchObject({ swipeSteps: false, swipeNext: true });
    expect(through(G2_START, burst)).toEqual([down]);
  });

  test("is a step per event when a long swipe sends more", () => {
    expect(through(STEPS, burst)).toEqual([down, down, down]);
  });

  test("pocket counts every step, so its pad's long drag moves as far as before", () => {
    expect(POCKET.hardware).toMatchObject({ swipeSteps: true, swipeNext: true });
    expect(through(POCKET.hardware, burst)).toEqual([down, down, down]);
  });

  test("lasts while each event comes within the window of the one before, however long it runs", () => {
    const long: [number, Msg][] = [0, 290, 580, 870].map((t) => [t, down]);
    expect(through(G2_START, long)).toEqual([down]);
  });

  test("ends at the window: a swipe just after it is a new step", () => {
    expect(through(G2_START, [[0, down], [SETTLE.burstMs, down]])).toEqual([down]);
    expect(through(G2_START, [[0, down], [SETTLE.burstMs + 1, down]])).toEqual([down, down]);
  });

  test("that changes direction starts a new swipe at once", () => {
    expect(through(G2_START, [[0, down], [80, down], [160, up], [240, up], [320, down]])).toEqual([down, up, down]);
  });

  test("ends at any other gesture", () => {
    expect(through(G2_START, [[0, down], [80, tap], [160, down]])).toEqual([down, tap, down]);
  });
});

describe("the way round", () => {
  test("Even's down event is next while swipeNext is on", () => {
    expect(through(G2_START, [[0, down], [1000, up]])).toEqual([down, up]);
  });

  test("swipes are turned round when it is off, and bursts still collapse by what the device sent", () => {
    expect(through(TURNED, [[0, down], [1000, up]])).toEqual([up, down]);
    expect(through(TURNED, [[0, down], [80, down], [1000, up]])).toEqual([up, down]);
    expect(through({ swipeNext: false, swipeSteps: true }, [[0, down], [80, down]])).toEqual([up, up]);
  });

  test("taps and holds are never turned or dropped by it", () => {
    const hold: Msg = { type: "hold.start" };
    expect(through(TURNED, [[0, tap], [1000, hold], [2000, { type: "double" }]])).toEqual([tap, hold, { type: "double" }]);
  });
});

describe("a phantom scroll after a page write", () => {
  test("is dropped within the window of the write, and kept after it", () => {
    expect(through(G2_START, [[1000, up]], 1000 - SETTLE.phantomMs)).toEqual([]);
    expect(through(G2_START, [[1000, up]], 1000 - SETTLE.phantomMs - 1)).toEqual([up]);
  });

  test("going the other way from a swipe whose step wrote the page is dropped", () => {
    expect(through(G2_START, [[0, down], [40, up]], 10)).toEqual([down]);
    expect(through(STEPS, [[0, down], [40, up]], 10)).toEqual([down]);
  });

  test("does not end the swipe it came in", () => {
    expect(through(G2_START, [[0, down], [40, up], [120, down]], 10)).toEqual([down]);
  });

  test("cannot be told from a swipe that carries on, so a long swipe still steps through its own writes", () => {
    expect(through(STEPS, [[0, down], [100, down]], 60)).toEqual([down, down]);
  });
});

describe("a click after a hold", () => {
  test("is the release's own click within the window, dropped once", () => {
    expect(through(G2_START, [[0, release], [SETTLE.releaseClickMs, tap]])).toEqual([release]);
    expect(through(G2_START, [[0, release], [200, tap], [400, tap]])).toEqual([release, tap]);
  });

  test("is a tap after it, and with no hold before it a click is always a tap", () => {
    expect(through(G2_START, [[0, release], [SETTLE.releaseClickMs + 1, tap]])).toEqual([release, tap]);
    expect(through(G2_START, [[0, tap], [100, tap]])).toEqual([tap, tap]);
  });

  test("leaves a hold's start and a double tap alone", () => {
    const start: Msg = { type: "hold.start" };
    expect(through(G2_START, [[0, release], [100, start], [200, { type: "double" }]])).toEqual([release, start, { type: "double" }]);
  });
});

describe("a surface with no firmware", () => {
  const direct = (answers: Answers, at: number, msg: Msg, s = UNSETTLED) => settle(s, msg, { now: at, wroteAt: 0 }, answers, SETTLE_DIRECT);

  test("a swipe that starts just after a page changed is the operator's, and counts", () => {
    expect(direct(POCKET.hardware, 10, down).msg).toEqual(down);
    expect(direct(POCKET.hardware, 0, up).msg).toEqual(up);
  });

  test("dragging back at once after a step steps back", () => {
    const first = direct(POCKET.hardware, 5, down);
    expect(direct(POCKET.hardware, 40, up, first.settled).msg).toEqual(up);
  });

  test("a tap straight after letting go of a hold is a tap", () => {
    const released = direct(POCKET.hardware, 0, release);
    expect(direct(POCKET.hardware, 100, tap, released.settled).msg).toEqual(tap);
  });

  test("a burst is still one swipe where the count answer is off", () => {
    const first = direct(G2_START, 0, down);
    expect(direct(G2_START, 80, down, first.settled).msg).toBeNull();
  });
});
