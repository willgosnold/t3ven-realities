// Pocket: the same HUD in a phone browser. Now and a card's menu land on its canvas as on the
// glasses, the unpaired screen points at pocket's own Settings, and the sheet opens and closes.
import type { Journey } from "../lib/journey.ts";

export const pocket: Journey = {
  feature: "pocket",
  surface: "pocket",
  scenario: "question",
  async run(j) {
    await j.see(/^1\/1 +asked[\s\S]*\? web: which migration first/);
    await j.shot("now");
    await j.press("click");
    await j.see(/^Answer$/m);
    await j.shot("card-menu");
    await j.choose(/^Answer$/);
    await j.see(/^(?=[\s\S]*Squash the two billing migrations)(?=[\s\S]*^Keep separate$)/m);
    await j.shot("question");
    await j.press("double_click");
    await j.press("double_click");
    await j.see(/^1\/1 +asked/);
    await j.tapPhone("Settings");
    await j.seePhone(/Hardware[\s\S]*Run the check[\s\S]*Simulate[\s\S]*Drop releases/i);
    await j.revealPhone("Hardware");
    await j.phoneShot("settings-hardware");
    await j.revealPhone("Simulate");
    await j.phoneShot("settings-simulate");
    await j.tapPhone("Forget");
    await j.tapPhone("Tap again to forget");
    await j.tapPhone("Back to the HUD");
    await j.see(/^T3ven Pocket\n\nNot paired yet\.\nTap Settings below\nto pair with your T3 server\.$/);
    await j.shot("unpaired-points-at-settings");
  },
};
