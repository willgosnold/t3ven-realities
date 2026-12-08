import { describe, expect, test } from "bun:test";
import type { ThreadShell } from "../t3/types.ts";
import { paintsAtOnce, update, view } from "./loop.ts";
import { layout, patch, type Page } from "./page.ts";
import { asking, changed, clock, failed, finished, iso, labels, openFromNow, snapshot, T0, textOf, working } from "./screens/fixtures.ts";
import { effectKey, initialState, top, type Effect, type Msg, type RestSettings, type State } from "./state.ts";
import { G2, withMenus, type Menus } from "../surface/profile.ts";

const SEC = 1000;
const ON: RestSettings = { afterMs: 30 * SEC, count: true };
const tap: Msg = { type: "tap", target: null };
const down: Msg = { type: "scroll", edge: "bottom" };
const hold: Msg = { type: "hold.start" };
const double: Msg = { type: "double" };

/**
 * The HUD on a clock the test turns: the real update and view, with every timer the kernel asks
 * for run in virtual time and dropped when the kernel cancels it, as the drivers do.
 */
function glasses(threads: ThreadShell[], settings: RestSettings = ON) {
  let state: State = initialState();
  let now = 0;
  const timers = new Map<string, { at: number; msg: Msg }>();
  const effects: Effect[] = [];
  const send = (...msgs: Msg[]) => {
    for (const msg of msgs) {
      const step = update(state, msg);
      state = step.state;
      for (const e of step.effects) {
        effects.push(e);
        if (e.type === "rest.timer") timers.set(effectKey(e), { at: now + e.ms, msg: { type: "rest.due", id: e.id } });
        if (e.type === "cancel") timers.delete(effectKey(e.effect));
      }
    }
  };
  const g = {
    send,
    advance(ms: number) {
      const end = now + ms;
      for (let next = earliest(); next && next[1].at <= end; next = earliest()) {
        timers.delete(next[0]);
        now = next[1].at;
        send(next[1].msg);
      }
      now = end;
    },
    get state() {
      return state;
    },
    page: (): Page => view(state),
    strip: () => view(state).strip?.text ?? "",
    dark: () => textOf(view(state)) === "",
    /** Effects since the last call. */
    effects: () => effects.splice(0),
  };
  const earliest = () => [...timers].sort(([, a], [, b]) => a.at - b.at)[0];
  send({ type: "t3.connection", status: "live" }, { type: "rest.settings", settings }, { type: "t3.shell", items: [snapshot(10, threads)] }, clock(T0));
  g.effects();
  return g;
}

/** A run that ends after the HUD booted, so it lands as a new stop. */
const later = { updatedAt: iso(T0 + 1000), latestRunCompletedAt: iso(T0 + 1000) };

describe("rest", () => {
  test("after the wait with no input, the glasses go dark, and nothing is lit when nothing waits", () => {
    const g = glasses([]);
    expect(textOf(g.page())).toContain("All clear");
    g.advance(30 * SEC - 1);
    expect(g.dark()).toBe(false);
    g.advance(1);
    expect(g.page()).toEqual({ strip: { text: "" }, body: { kind: "text", text: "" } });
  });

  test("with cards waiting, rest shows only how many, unless the operator turned the count off", () => {
    const cards = [finished("a"), finished("b"), asking("c")];
    const g = glasses(cards);
    g.advance(30 * SEC);
    expect(g.page()).toEqual({ strip: { text: "3 waiting" }, body: { kind: "text", text: "" } });
    const off = glasses(cards, { afterMs: 30 * SEC, count: false });
    off.advance(30 * SEC);
    expect(off.page()).toEqual({ strip: { text: "" }, body: { kind: "text", text: "" } });
  });

  test("every gesture restarts the wait", () => {
    const g = glasses([finished("a"), finished("b")]);
    g.advance(20 * SEC);
    g.send(down);
    g.advance(20 * SEC);
    expect(g.dark()).toBe(false);
    g.advance(10 * SEC);
    expect(g.dark()).toBe(true);
  });

  test("Rest after: never keeps the glasses lit", () => {
    const g = glasses([finished("a")], { afterMs: null, count: true });
    g.advance(3600 * SEC);
    expect(textOf(g.page())).toContain("web: a");
  });

  test("a new setting applies at once and wakes the glasses", () => {
    const g = glasses([finished("a")]);
    g.advance(30 * SEC);
    g.send({ type: "rest.settings", settings: { afterMs: 10 * SEC, count: true } });
    expect(g.dark()).toBe(false);
    g.advance(10 * SEC);
    expect(g.dark()).toBe(true);
  });
});

describe("waking", () => {
  test("a tap or a scroll at rest only wakes, to exactly the card the operator left", () => {
    const g = glasses([finished("a"), finished("b"), finished("c")]);
    g.send(down);
    const before = g.page();
    for (const gesture of [tap, down, { type: "scroll", edge: "top" } as Msg, double]) {
      g.advance(30 * SEC);
      expect(g.dark()).toBe(true);
      g.send(gesture);
      expect(g.page()).toEqual(before);
      expect(g.state.nav).toHaveLength(1);
    }
    expect(g.effects().some((e) => e.type === "app.exit")).toBe(false);
  });

  test("rest keeps the stack: a card's menu wakes as that menu", () => {
    const g = glasses([finished("a"), finished("b")]);
    g.send(tap);
    const menu = labels(g.page());
    g.advance(30 * SEC);
    expect(g.dark()).toBe(true);
    g.send(tap);
    expect(top(g.state)).toEqual({ kind: "card", threadId: "b" });
    expect(labels(g.page())).toEqual(menu);
  });

  test("a hold at rest wakes and starts talking at once, to where the screen sends words", () => {
    const g = glasses([finished("a"), finished("b")]);
    g.send(down);
    expect(textOf(g.page())).toContain("web: a");
    g.advance(30 * SEC);
    g.send(hold);
    expect(top(g.state).kind).toBe("voice");
    expect(g.state.voice?.to).toEqual({ kind: "thread", threadId: "a" });
    expect(g.effects().map((e) => e.type)).toContain("voice.listen");
  });
});

describe("when not to rest", () => {
  test("never while recording or while the words wait for a confirm", () => {
    const g = glasses([finished("a")]);
    g.send(hold);
    g.advance(600 * SEC);
    expect(textOf(g.page())).toContain("Listening");
    g.send({ type: "voice.final", take: 1, text: "ship it", autoSend: false });
    g.advance(600 * SEC);
    expect(textOf(g.page())).toBe("ship it");
    expect(g.page().hint).toStartWith("Tap sends.");
  });

  test("a working thread's ticker the operator opened rests later than the deck", () => {
    const g = glasses([working("w", 5)]);
    for (const msg of openFromNow(g.state, "w")) g.send(msg);
    expect(top(g.state)).toEqual({ kind: "thread", threadId: "w" });
    g.advance(30 * SEC);
    expect(g.dark()).toBe(false);
    g.advance(90 * SEC);
    expect(g.dark()).toBe(true);
  });
});

describe("peek", () => {
  const rested = (threads: ThreadShell[]) => {
    const g = glasses(threads);
    g.advance(30 * SEC);
    expect(g.dark()).toBe(true);
    return g;
  };

  test("a thread that stops while the glasses rest shows one line for a few seconds, then they rest again", () => {
    const g = rested([working("w", 5)]);
    g.send(changed(finished("w", later)));
    expect(g.page()).toEqual({ strip: { text: "+ web: w" }, body: { kind: "text", text: "" } });
    g.advance(5 * SEC - 1);
    expect(g.strip()).toBe("+ web: w");
    g.advance(1);
    expect(g.strip()).toBe("1 waiting");
  });

  test("a peek, and its end, paint at once, as input does, so the line shows its full five seconds", () => {
    const g = rested([working("w", 5), working("x", 5)]);
    const stop = changed(finished("w", later));
    const before = g.state;
    g.send(stop);
    expect(paintsAtOnce(before, g.state, stop)).toBe(true);
    const tick = clock(T0 + 2 * SEC);
    const peeking = g.state;
    g.send(tick);
    expect(paintsAtOnce(peeking, g.state, tick)).toBe(false);
    const shown = g.state;
    g.advance(5 * SEC);
    expect(paintsAtOnce(shown, g.state, { type: "rest.due", id: shown.rest.id })).toBe(true);
    const lit = glasses([working("x", 5)]);
    const data = changed(working("x", 4));
    const was = lit.state;
    lit.send(data);
    expect(paintsAtOnce(was, lit.state, data)).toBe(false);
    expect(paintsAtOnce(was, was, tap)).toBe(true);
  });

  test("a question or a failure peeks the same way", () => {
    const g = rested([working("q", 5), working("f", 5)]);
    g.send(changed(asking("q", later)));
    expect(g.strip()).toBe("? web: q");
    g.advance(5 * SEC);
    g.send(changed(failed("f", later)));
    expect(g.strip()).toBe("x web: f");
  });

  test("stops in a burst show the count, never a stack, and the line stays its few seconds from the last", () => {
    const g = rested([working("a", 5), working("b", 5), working("c", 5)]);
    g.send(changed(finished("a", later)));
    g.advance(4 * SEC);
    g.send(changed(finished("b", later)));
    expect(g.strip()).toBe("2 new");
    g.advance(4 * SEC);
    g.send(changed(failed("c", later)));
    expect(g.strip()).toBe("3 new");
    g.advance(5 * SEC - 1);
    expect(g.strip()).toBe("3 new");
    g.advance(1);
    expect(g.strip()).toBe("3 waiting");
  });

  test("nothing peeks while the glasses are lit: the count on Now changes under the card on screen", () => {
    const g = glasses([finished("a"), working("w", 5)]);
    g.send(changed(finished("w", later)));
    expect(g.dark()).toBe(false);
    expect(g.strip()).toStartWith("2/2 ");
  });

  test("a tap during a peek opens that thread's card, from wherever the operator was", () => {
    const g = glasses([finished("a"), working("w", 5)]);
    for (const msg of openFromNow(g.state, "a")) g.send(msg);
    g.advance(30 * SEC);
    g.send(changed(finished("w", later)));
    g.send(tap);
    expect(g.state.nav).toEqual([{ kind: "home", at: { threadId: "w", index: 0 } }]);
    expect(textOf(g.page())).toContain("+ web: w");
  });

  test("a hold during a peek talks to that thread", () => {
    const g = rested([finished("a"), working("w", 5)]);
    g.send(changed(finished("w", later)));
    g.send(hold);
    expect(g.state.voice?.to).toEqual({ kind: "thread", threadId: "w" });
    g.send({ type: "double" });
    expect(g.state.nav).toEqual([{ kind: "home", at: { threadId: "w", index: 0 } }]);
  });

  test("a double tap during a peek lets the glasses rest again", () => {
    const g = rested([working("w", 5)]);
    g.send(changed(finished("w", later)));
    g.send(double);
    expect(g.strip()).toBe("1 waiting");
    expect(g.effects().some((e) => e.type === "app.exit")).toBe(false);
  });
});

describe("on the glasses", () => {
  const swap = (a: Page, b: Page, menus: Menus = "text") => patch(layout(a, withMenus(G2, menus)), layout(b, withMenus(G2, menus))).kind;

  test("resting, peeking and waking on Now are text updates in place", () => {
    const g = glasses([finished("a"), working("w", 5)]);
    const awake = g.page();
    g.advance(30 * SEC);
    const dark = g.page();
    g.send(changed(finished("w", later)));
    const peek = g.page();
    expect([swap(awake, dark), swap(dark, peek), swap(peek, dark), swap(dark, awake)]).toEqual(["upgrade", "upgrade", "upgrade", "upgrade"]);
  });

  test("so are resting and waking on a thread", () => {
    const g = glasses([finished("a")]);
    for (const msg of openFromNow(g.state, "a")) g.send(msg);
    const awake = g.page();
    g.advance(30 * SEC);
    expect(swap(awake, g.page())).toBe("upgrade");
  });

  test("a menu painted as text rests and wakes as a text update, its cursor where it was; as a list it rebuilds", () => {
    const g = glasses([finished("a")]);
    g.send(tap, down, down);
    const awake = g.page();
    g.advance(30 * SEC);
    const dark = g.page();
    g.send(tap);
    expect([swap(awake, dark), swap(dark, g.page())]).toEqual(["upgrade", "upgrade"]);
    expect(g.page()).toEqual(awake);
    expect([swap(awake, dark, "list"), swap(dark, awake, "list")]).toEqual(["rebuild", "rebuild"]);
  });

  test("a screen at rest wants nothing, so a thread that finishes in the dark is not marked seen until it is on screen", () => {
    const g = glasses([working("w", 5)]);
    for (const msg of openFromNow(g.state, "w")) g.send(msg);
    g.advance(120 * SEC);
    expect(g.effects().filter((e) => e.type === "cancel").map((e) => (e as { effect: Effect }).effect.type)).toContain("t3.subscribeThread");
    g.send(changed(finished("w", later)), double);
    expect(g.effects().some((e) => e.type === "t3.visit")).toBe(false);
    g.send(down);
    expect(top(g.state)).toEqual({ kind: "thread", threadId: "w" });
    expect(g.effects().map((e) => e.type)).toEqual(expect.arrayContaining(["t3.subscribeThread", "t3.visit"]));
  });
});
