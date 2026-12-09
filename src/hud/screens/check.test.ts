import { describe, expect, test } from "bun:test";
import { CHECK, CHECKED, report, swipeFindings, verdict, type Heard } from "../check.ts";
import { activeProfile, view } from "../loop.ts";
import { layout, patch } from "../page.ts";
import { G2, HARDWARE_KEYS, PROBE_HARDWARE, SETTLE } from "../../surface/profile.ts";
import { top, type Effect, type Msg, type State } from "../state.ts";
import { finished, items, live, run, textOf } from "./fixtures.ts";

const start: Msg = { type: "check.start" };
const tap: Msg = { type: "tap", target: null };
const hold: Msg = { type: "hold.start" };
const release: Msg = { type: "hold.end" };
const painted = (call: "rebuild" | "upgrade", ms: number): Msg => ({ type: "painted", call, ms });
const due = (step: "release" | "rebuild" | "update" | "swipe" | "mic"): Msg => ({ type: "check.due", step });
const pick = (state: State, label: RegExp): Msg => ({ type: "tap", target: items(view(state)).find((i) => label.test(i.label))?.target ?? null });
const step = (state: State) => {
  const s = top(state);
  return s.kind === "check" ? s.step : s.kind;
};
const saved = (effects: Effect[]) => effects.find((e) => e.type === "hardware.save");

/** From Now to the first timing step, with a hold and its release on the way. */
const toRebuild = () => run(live([finished("a")]), start, tap, hold, release);

describe("the first-day check", () => {
  test("the phone starts it over whatever is on the glasses, and it paints with every answer optimistic", () => {
    const { state } = run(live([finished("a")]), start);
    expect(step(state)).toBe("intro");
    expect(state.profile.hardware).toEqual(G2.hardware);
    expect(activeProfile(state).hardware).toEqual(PROBE_HARDWARE);
    expect(activeProfile(run(state, { type: "double" }).state).hardware).toEqual(G2.hardware);
  });

  test("a hold and its release answer two guesses, and a hold never starts talking", () => {
    const { state } = run(live([finished("a")]), start, tap, hold);
    expect(step(state)).toBe("release");
    expect(state.voice).toBeNull();
    expect(step(run(state, release).state)).toBe("rebuild");
    const missing = run(state, due("release")).state;
    expect(step(missing)).toBe("rebuild");
    const s = top(missing);
    expect(s.kind === "check" && s.found).toEqual({
      hold: { value: true, how: "a hold arrived" },
      release: { value: false, how: "no release within 3 s of the hold" },
    });
  });

  test("a tap where a hold should be means holds do not reach the app, and the release goes untested", () => {
    const s = top(run(live([finished("a")]), start, tap, tap).state);
    expect(s.kind === "check" && s.step).toBe("rebuild");
    expect(s.kind === "check" && [s.found.hold?.value, s.found.release?.value]).toEqual([false, false]);
  });

  test("it times rebuilds by swapping a list and a text page, and text updates in place, by their medians", () => {
    let { state } = toRebuild();
    const layoutOf = (s: State) => layout(view(s), activeProfile(s));
    const kinds: string[] = [];
    let last = state;
    for (let i = 0; i < CHECK.rebuildSamples; i++) {
      kinds.push(view(state).body.kind);
      last = state;
      state = run(state, painted("upgrade", 5), painted("rebuild", 40 + i)).state;
    }
    expect(kinds).toEqual(["menu", "text", "menu", "text", "menu", "text"]);
    expect(step(state)).toBe("update");
    // The update step starts from the rebuild step's last page in place, so its first paint is already a sample.
    expect(patch(layoutOf(last), layoutOf(state)).kind).toBe("upgrade");
    const texts = new Set<string>();
    for (let i = 0; i < CHECK.updateSamples; i++) {
      texts.add(textOf(view(state)));
      state = run(state, painted("rebuild", 9), painted("upgrade", 400)).state;
    }
    expect(texts.size).toBe(CHECK.updateSamples);
    const s = top(state);
    expect(s.kind === "check" && s.step).toBe("glyphs");
    expect(s.kind === "check" && s.found.rebuild).toEqual({ value: true, how: "median 42 ms over 6 rebuilds, quick is 250 ms or less" });
    expect(s.kind === "check" && s.found.update?.value).toBe(false);
  });

  test("a timing step that sees nothing land gives up with no", () => {
    const s = top(run(toRebuild().state, due("rebuild")).state);
    expect(s.kind === "check" && s.found.rebuild).toEqual({ value: false, how: "no rebuild landed in 10 s" });
  });

  test("it asks what the operator reads, then saves every switch and leaves on a tap", () => {
    let { state } = toRebuild();
    state = run(state, due("rebuild"), due("update")).state;
    expect(view(state).body.kind === "menu" && view(state).body).toMatchObject({ detail: expect.stringContaining("Résumé") });
    state = run(state, pick(state, /^Yes/)).state;
    expect(step(state)).toBe("levels");
    expect(view(state).hint).toBe("This bottom line is dim.");
    state = run(state, pick(state, /^No/)).state;
    expect(step(state)).toBe("swipe");
    state = run(state, due("swipe")).state;
    expect(step(state)).toBe("mic");
    const end = run(state, { type: "check.heard", frames: 597 }, due("mic"));
    expect(step(end.state)).toBe("done");
    const found = (saved(end.effects) as Extract<Effect, { type: "hardware.save" }>).found;
    expect(verdict(found, G2.hardware)).toEqual({ glyphs: true, hold: true, levels: false, openMic: true, rebuild: false, release: true, swipeNext: true, swipeSteps: false, update: false });
    expect(textOf(view(end.state))).toContain("The switches are set.");
    expect(step(run(end.state, tap).state)).toBe("home");
  });

  test("it holds the mic open for a minute and counts the frames: most of them is yes, a gap is no", () => {
    let { state } = toRebuild();
    state = run(state, due("rebuild"), due("update")).state;
    state = run(state, pick(state, /^Yes/)).state;
    state = run(state, pick(state, /^No/), due("swipe")).state;
    expect([...state.issued.values()]).toContainEqual({ type: "check.mic", ms: CHECK.micMs });
    expect(textOf(view(run(state, { type: "check.heard", frames: 120 }).state))).toContain("120 of 600 frames");
    const short = top(run(state, { type: "check.heard", frames: 300 }, due("mic")).state);
    expect(short.kind === "check" && short.found.openMic).toEqual({ value: false, how: "300 of 600 frames in 60 s; 540 or more is yes" });
    const none = top(run(state, due("mic")).state);
    expect(none.kind === "check" && none.found.openMic?.value).toBe(false);
  });

  test("a double tap leaves at any step and saves nothing", () => {
    const { state, effects } = run(live([finished("a")]), start, tap, hold, { type: "double" });
    expect(step(state)).toBe("home");
    expect(saved(effects)).toBeUndefined();
  });

  test("the glasses never rest while it waits on the operator", () => {
    const { state } = run(live([finished("a")]), { type: "rest.settings", settings: { afterMs: 10_000, count: true } }, start);
    expect([...state.issued.values()].some((e) => e.type === "rest.timer")).toBe(false);
  });

  test("its table has one row per switch, ready to paste", () => {
    expect(CHECKED.map((c) => c.key).sort()).toEqual([...HARDWARE_KEYS]);
    const table = report({ hold: { value: false, how: "no hold | arrived" } }, Date.UTC(2026, 11, 8, 9, 30), "the G2 glasses");
    expect(table.split("\n")).toEqual([
      "First-day check, 2026-12-08 09:30 UTC, on the G2 glasses.",
      "",
      "| Assumption | Result | How the check knew | Switch |",
      "|---|---|---|---|",
      "| Plain hold reaches the app | Does not reach the app | no hold / arrived | `hold` off |",
      "| Release event can go missing | Not checked |  | `release` unchanged |",
      "| Rebuild is slow and flickers | Not checked |  | `rebuild` unchanged |",
      "| Text update takes about 59 ms | Not checked |  | `update` unchanged |",
      "| Font has only ASCII | Not checked |  | `glyphs` unchanged |",
      "| Text brightness steps show | Not checked |  | `levels` unchanged |",
      "| Swipe down sends SCROLL_BOTTOM_EVENT | Not checked |  | `swipeNext` unchanged |",
      "| One swipe can send several scroll events | Not checked |  | `swipeSteps` unchanged |",
      "| The mic can stay open while the display is awake | Not checked |  | `openMic` unchanged |",
    ]);
  });
});

/** Swipes `s` apart, each a burst of events `gap` ms apart: [edge, events, source?] per swipe. */
function swipes(list: [("top" | "bottom"), number, ("ring" | "right" | "left")?][], gap = 80, s = 2_000): Heard[] {
  return list.flatMap(([edge, n, source], i) => Array.from({ length: n }, (_, k): Heard => ({ kind: "scroll", edge, ...(source && { source }), at: i * s + k * gap })));
}
const SIX_SHORT_LONG: [("top" | "bottom"), number][] = [["bottom", 1], ["bottom", 1], ["bottom", 1], ["bottom", 3], ["bottom", 2], ["bottom", 4]];

describe("the swipe step", () => {
  /** From Now to the swipe step. */
  const toSwipe = () => {
    let { state } = toRebuild();
    state = run(state, due("rebuild"), due("update")).state;
    state = run(state, pick(state, /^Yes/)).state;
    return run(state, pick(state, /^Yes/)).state;
  };
  const scroll = (edge: "top" | "bottom", at: number): Msg => ({ type: "scroll", edge, at });

  test("asks for swipes towards the next line, never naming a direction, and counts them as they come", () => {
    let state = toSwipe();
    expect(step(state)).toBe("swipe");
    expect(view(state).strip?.aside).toBe("7/8 Swipe");
    expect(textOf(view(state))).toContain("Swipe towards the next line: three short swipes");
    expect(textOf(view(state))).not.toMatch(/\b(up|down|forward|back)\b/i);
    state = run(state, scroll("bottom", 0), scroll("bottom", 2000), scroll("bottom", 2080)).state;
    expect(textOf(view(state))).toContain("Short swipes: 2 of 3.");
    state = run(state, scroll("bottom", 4000), scroll("bottom", 6000)).state;
    expect(textOf(view(state))).toContain("Now three long swipes the same way");
    expect(textOf(view(state))).toContain("Long swipes: 1 of 3.");
    expect([...state.issued.values()]).toContainEqual({ type: "check.timer", step: "swipe", ms: CHECK.swipeWaitMs });
  });

  test("waits a moment after the sixth swipe starts, then sets both answers from the raw events", () => {
    let state = toSwipe();
    for (const h of swipes(SIX_SHORT_LONG)) state = run(state, h.kind === "scroll" ? scroll(h.edge, h.at) : tap).state;
    expect([...state.issued.values()]).toContainEqual({ type: "check.timer", step: "swipe", ms: CHECK.swipeSettleMs });
    state = run(state, due("swipe")).state;
    expect(step(state)).toBe("mic");
    const s = top(state);
    expect(s.kind === "check" && [s.found.swipeNext?.value, s.found.swipeSteps?.value]).toEqual([true, true]);
  });

  test("a tap while swiping is counted, not obeyed", () => {
    let state = toSwipe();
    state = run(state, scroll("bottom", 0), { type: "tap", target: null, at: 900 }).state;
    expect(step(state)).toBe("swipe");
    const s = top(run(state, due("swipe")).state);
    expect(s.kind === "check" && s.found.swipeNext?.how).toContain("1 tap came while you only swiped");
  });
});

describe("the swipe rule", () => {
  const rule = (heard: Heard[]) => {
    const f = swipeFindings(heard);
    return { next: f.swipeNext?.value, steps: f.swipeSteps?.value, how: [f.swipeNext?.how, f.swipeSteps?.how] };
  };

  test("event 2 for the short swipes is next as Even says; event 1 turns swipes round", () => {
    expect(rule(swipes(SIX_SHORT_LONG)).next).toBe(true);
    const turned = rule(swipes(SIX_SHORT_LONG.map(([, n]) => ["top", n])));
    expect(turned.next).toBe(false);
    expect(turned.how[0]).toBe("the short swipes sent event 1 (Even's swipe up); 0 taps came while you only swiped");
  });

  test("yes on the count only when every short swipe sent one event and every long one more", () => {
    expect(rule(swipes(SIX_SHORT_LONG))).toMatchObject({ steps: true });
    expect(rule(swipes(SIX_SHORT_LONG)).how[1]).toBe("short swipes sent 1, 1, 1 events and long ones 3, 2, 4; yes is 1 for each short and 2 or more for each long; 0 taps came while you only swiped");
  });

  test("a short swipe that sent two events is no: a repeat cannot be told from a step", () => {
    expect(rule(swipes([["bottom", 1], ["bottom", 2], ["bottom", 1], ["bottom", 3], ["bottom", 3], ["bottom", 3]])).steps).toBe(false);
  });

  test("a long swipe that sent one event is no: the count does not follow the length", () => {
    expect(rule(swipes([["bottom", 1], ["bottom", 1], ["bottom", 1], ["bottom", 3], ["bottom", 1], ["bottom", 3]])).steps).toBe(false);
  });

  test("every swipe sending one event, or every swipe two, is no", () => {
    expect(rule(swipes(SIX_SHORT_LONG.map(([e]) => [e, 1]))).steps).toBe(false);
    expect(rule(swipes(SIX_SHORT_LONG.map(([e]) => [e, 2]))).steps).toBe(false);
  });

  test("too few swipes leave the count unanswered, and fewer than three the way round too", () => {
    const five = rule(swipes(SIX_SHORT_LONG.slice(0, 5)));
    expect([five.next, five.steps]).toEqual([true, null]);
    expect(five.how[1]).toBe("5 swipes came, 6 are needed; 0 taps came while you only swiped");
    const two = rule(swipes(SIX_SHORT_LONG.slice(0, 2)));
    expect([two.next, two.steps]).toEqual([null, null]);
    expect(two.how[0]).toBe("2 short swipes came, 3 are needed; 0 taps came while you only swiped");
    expect(rule([])).toMatchObject({ next: null, steps: null });
  });

  test("a ring and a temple that disagree leave the way round unanswered and say what each sent", () => {
    const mixed = rule(swipes([["bottom", 1, "ring"], ["top", 1, "right"], ["bottom", 1, "ring"], ["bottom", 2, "ring"], ["bottom", 2, "ring"], ["bottom", 2, "ring"]]));
    expect(mixed.next).toBeNull();
    expect(mixed.how[0]).toBe("the short swipes disagreed: the ring sent event 2 (Even's swipe down), the right temple sent event 1 (Even's swipe up); 0 taps came while you only swiped");
    expect(mixed.steps).toBe(true);
  });

  test("a ring and a temple that agree answer it, and say where the swipes came from", () => {
    const agreed = rule(swipes([["bottom", 1, "ring"], ["bottom", 1, "left"], ["bottom", 1, "ring"]]));
    expect(agreed.next).toBe(true);
    expect(agreed.how[0]).toBe("the short swipes sent event 2 (Even's swipe down) from the ring and the left temple; 0 taps came while you only swiped");
  });

  test("events further apart than the burst window are separate swipes; a swipe's way is its first event's", () => {
    const apart = swipes([["bottom", 2]], SETTLE.burstMs + 1);
    expect(rule(apart).how[0]).toContain("2 short swipes came");
    const phantom: Heard[] = [{ kind: "scroll", edge: "bottom", at: 0 }, { kind: "scroll", edge: "top", at: 40 }, ...swipes([["bottom", 1], ["bottom", 1]], 80, 2000).map((h) => ({ ...h, at: h.at + 2000 }))];
    expect(rule(phantom).next).toBe(true);
  });

  test("taps are counted in both answers and set neither", () => {
    const tapped: Heard[] = [...swipes(SIX_SHORT_LONG), { kind: "tap", at: 900 }, { kind: "tap", at: 2900 }];
    const r = rule(tapped);
    expect([r.next, r.steps]).toEqual([true, true]);
    expect(r.how.every((h) => h?.endsWith("; 2 taps came while you only swiped"))).toBe(true);
  });

  test("an unanswered finding keeps the switch and reads as such in the table", () => {
    const found = swipeFindings([]);
    expect(verdict(found, G2.hardware)).toEqual(G2.hardware);
    expect(report(found, 0, "x")).toContain("| One swipe can send several scroll events | Not answered | 0 swipes came, 6 are needed; 0 taps came while you only swiped | `swipeSteps` unchanged |");
  });
});

test("an answer from the phone changes the next page at once, with no reload", () => {
  const levels = (state: State) => new Set(layout(view(state), activeProfile(state)).flatMap((c) => (c.kind === "text" ? [c.level] : [])));
  const before = live([finished("a")]);
  expect(levels(before)).toEqual(new Set([4]));
  const after = run(before, { type: "hardware", hardware: { ...G2.hardware, levels: true } }).state;
  expect(levels(after)).toEqual(new Set([2, 4]));
});
