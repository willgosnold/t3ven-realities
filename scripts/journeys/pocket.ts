// Pocket: the same HUD in a phone browser. Now and a card's menu land on its canvas as on the
// glasses, the unpaired screen points at pocket's own Settings, and the sheet opens and closes.
// Settings is a thumb's 48 px tall, and Back to the HUD stays on screen however far the sheet scrolls.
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
    const gear = Number(await j.evaluate(`document.getElementById("open-settings").getBoundingClientRect().height`, "measure Settings"));
    if (gear < 48) throw new Error(`Settings is ${gear} px tall, under a thumb's 48`);
    await j.tapPhone("Settings");
    await j.seePhone(/Hardware[\s\S]*Run the check[\s\S]*Simulate[\s\S]*Drop releases/i);
    const back = JSON.parse(await j.evaluate(
      `(() => { window.scrollTo(0, document.documentElement.scrollHeight); const r = document.getElementById("close-settings").getBoundingClientRect(); return JSON.stringify({ top: r.top, bottom: r.bottom, h: innerHeight, scrolled: scrollY }); })()`,
      "scroll the sheet to its end, find Back to the HUD",
    )) as { top: number; bottom: number; h: number; scrolled: number };
    if (back.scrolled < 1000) throw new Error(`the sheet scrolled only ${back.scrolled} px`);
    if (back.top < 0 || back.bottom > back.h) throw new Error(`Back to the HUD is off screen at the sheet's end: ${JSON.stringify(back)}`);
    await j.phoneShot("settings-scrolled-back-stays");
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
