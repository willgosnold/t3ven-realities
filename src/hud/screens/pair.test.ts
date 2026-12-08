import { expect, test } from "bun:test";
import { update, view } from "../loop.ts";
import { initialState, type State } from "../state.ts";
import type { SurfaceKind } from "../../surface/surface.ts";
import { G2 } from "../../surface/profile.ts";

const pairing = (surface: SurfaceKind = "glasses"): State => ({ ...initialState(G2, surface), nav: [{ kind: "pair", why: { kind: "unpaired" } }] });
const text = (state: State) => (view(state).body.kind === "text" ? (view(state).body as { text: string }).text : "");

test("the whole screen says where to pair: the phone beside the glasses, or pocket's own Settings", () => {
  expect(text(pairing("glasses"))).toBe("T3ven Realities\n\nNot paired yet.\nOpen T3ven on your phone\nto pair with your T3 server.");
  expect(text(pairing("pocket"))).toBe("T3ven Pocket\n\nNot paired yet.\nTap Settings below\nto pair with your T3 server.");
  const ended: State = { ...pairing("pocket"), nav: [{ kind: "pair", why: { kind: "ended", server: "bob" } }] };
  expect(text(ended)).toBe("T3ven Pocket\n\nYour session with bob ended.\nTap Settings below\nand pair again.");
});

test("a tap does nothing, and a double tap leaves the app", () => {
  const state = pairing();
  expect(update(state, { type: "tap", target: null })).toEqual({ state, effects: [] });
  expect(update(state, { type: "double" }).effects).toEqual([{ type: "app.exit" }]);
});
