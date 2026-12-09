// Swipes settle before the loop sees them. One long swipe may reach the app as a burst of scroll
// events (docs/research/g2-gotchas.md, What other apps guard against). With the G2's starting
// answers a burst moves a text menu's cursor one row; with `A long swipe moves further` on, one
// row per event; with `Swipes go the way Even says` off, the other way.
import type { Journey } from "../lib/journey.ts";
import { cursorOn } from "./menus.ts";

const STEPS = "A long swipe moves further";
const count = (screen: string): string | undefined => /^\d+\/(\d+) /.exec(screen)?.[1];
const WAY = "Swipes go the way Even says";

export const settleBurst: Journey = {
  feature: "settle",
  scenario: "all",
  query: "menus=text&rest=never",
  async run(j) {
    await j.see(/^1\/\d+ +asked/);
    await j.press("click");
    await j.see(/^Answer\nTalk\nSnooze\nSettle/m);
    await cursorOn(j, "Answer");
    await j.burst("down", 2, 100);
    await cursorOn(j, "Talk");
    await j.shot("burst-moves-one-row");
    await j.togglePhone(STEPS);
    await j.burst("down", 2, 100);
    await cursorOn(j, "Settle");
    await j.shot("burst-moves-two-rows-when-counted");
    await j.togglePhone(STEPS);
    await j.togglePhone(WAY);
    await j.press("down");
    await cursorOn(j, "Snooze");
    await j.shot("down-turned-round");
    await j.togglePhone(WAY);
    await j.press("down");
    await cursorOn(j, "Settle");
  },
};

/** Pocket with Simulate's Repeat swipes: every swipe is three events and every page write is followed by a scroll. */
export const settlePocket: Journey = {
  feature: "settle",
  surface: "pocket",
  scenario: "all",
  query: "menus=text&rest=never",
  async run(j) {
    // As in pocket-drag: the scenario's threads finish for a while, and a new card moves the others along.
    await j.see(/^\d+\/\d+ /);
    for (let still = 0, last = ""; still < 5; still = count(j.screen()) === last ? still + 1 : 0, last = count(j.screen()) ?? "") await j.wait(1_000);
    for (let i = 0; i < 20 && !/^1\/\d+ +asked/.test(j.screen()); i++) await j.press("up");
    await j.see(/^1\/\d+ +asked/);
    await j.tapPhone("Settings");
    await j.togglePhone("Repeat swipes");
    await j.togglePhone(STEPS);
    await j.revealPhone("Simulate");
    await j.phoneShot("simulate-repeat-swipes");
    await j.tapPhone("Back to the HUD");
    await j.press("click");
    await j.see(/^Answer\nTalk\nSnooze\nSettle/m);
    await cursorOn(j, "Answer");
    await j.press("down");
    await cursorOn(j, "Talk");
    await j.shot("one-swipe-one-row");
    await j.press("down");
    await cursorOn(j, "Snooze");
    await j.press("up");
    await cursorOn(j, "Talk");
    await j.shot("one-swipe-back-one-row");
  },
};
