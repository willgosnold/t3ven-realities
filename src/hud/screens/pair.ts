// Pair: the whole screen while the app has no T3 session. It says why, and asks the surface what
// it is to say where pairing happens: the phone page beside the glasses, or pocket's own Settings.
import type { Unpaired } from "../../phone/state.ts";
import type { SurfaceKind } from "../../surface/surface.ts";
import type { ScreenModule } from "../state.ts";

type Pair = { kind: "pair"; why: Unpaired };

const NAME: Record<SurfaceKind, string> = { glasses: "T3ven Realities", pocket: "T3ven Pocket" };
const WHERE: Record<SurfaceKind, string> = { glasses: "Open T3ven on your phone", pocket: "Tap Settings below" };

/** The screen's text on a surface. ASCII. */
export function pairText(why: Unpaired, surface: SurfaceKind): string {
  const head = `${NAME[surface]}\n\n`;
  switch (why.kind) {
    case "pairing":
      return `${head}Pairing with ${why.host}...`;
    case "ended":
      return `${head}Your session with ${why.server} ended.\n${WHERE[surface]}\nand pair again.`;
    case "unpaired":
      return `${head}Not paired yet.\n${WHERE[surface]}\nto pair with your T3 server.`;
  }
}

export const pair: ScreenModule<Pair> = {
  view: (state, s) => ({ body: { kind: "text", text: pairText(s.why, state.surface) } }),
  update() {},
  talksTo: () => null,
};
