// The firmware scrolls a capture text container whose text overflows it, and then tells the app
// of a swipe only at its last line (simulator 0.9.5; cc-g2 rolled back a text menu on glasses for
// this). So no page may paint more text into the container that takes input than it shows.
import { expect, test } from "bun:test";
import { SHEET } from "../dev/sheet-states.ts";
import { G2, POCKET, withMenus } from "../surface/profile.ts";
import { activeProfile, view } from "./loop.ts";
import { layout } from "./page.ts";
import { lineCount } from "./text.ts";

test("on every screen in the sheet, the text that takes input fits its container, with menus as text or as lists", () => {
  const over: string[] = [];
  for (const row of SHEET)
    for (const device of [G2, withMenus(G2, "list"), POCKET]) {
      const state = { ...row.state(), profile: device };
      const profile = activeProfile(state);
      for (const c of layout(view(state), profile)) {
        if (c.kind !== "text" || !c.capture) continue;
        const lines = lineCount(c.content, c.w - 2 * c.pad);
        if (lines * profile.text.lineH + 2 * c.pad > c.h) over.push(`${row.name} on ${device.name}: ${lines} lines in ${c.h} px`);
      }
    }
  expect(over).toEqual([]);
  expect(SHEET.length).toBeGreaterThan(50);
});
