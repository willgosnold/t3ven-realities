// Pair: the whole screen while the app has no T3 session. The phone page writes the text.
import type { ScreenModule } from "../state.ts";

type Pair = { kind: "pair"; text: string };

export const pair: ScreenModule<Pair> = {
  view: (_state, s) => ({ body: { kind: "text", text: s.text } }),
  update() {},
  talksTo: () => null,
};
