import { expect, test } from "bun:test";
import { update, view } from "../loop.ts";
import { initialState, type State } from "../state.ts";

const pairing = (text: string): State => ({ ...initialState(), nav: [{ kind: "pair", text }] });

test("shows the phone's text on the whole screen", () => {
  expect(view(pairing("Not paired yet."))).toEqual({ body: { kind: "text", text: "Not paired yet." } });
});

test("a tap does nothing, and a double tap leaves the app", () => {
  const state = pairing("Not paired yet.");
  expect(update(state, { type: "tap", target: null })).toEqual({ state, effects: [] });
  expect(update(state, { type: "double" }).effects).toEqual([{ type: "app.exit" }]);
});
