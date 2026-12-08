// The hold switch off: "holds never arrive". Nothing offers a hold: the phone's Rest after row
// points at the Talk rows, Talk on Actions opens the voice page, whose hint says tap. A hold that
// does arrive still talks: the answer changes what the screens promise, never what input does.
import type { Journey } from "../lib/journey.ts";

function holdOff(menus: "list" | "text"): Journey {
  return {
    feature: "day-one",
    scenario: "working",
    query: `menus=${menus}&rest=never`,
    // A hold in the simulator needs the mic feeder, which only an ear journey starts.
    ear: true,
    async run(j) {
      await j.see(/1 agent working/);
      await j.seePhone(/Rest after\s*The glasses go dark[^\n]*A hold talks at once\./);
      await j.togglePhone("Hold reaches the app");
      await j.seePhone(/Rest after\s*The glasses go dark[^\n]*A tap wakes them\. Then Talk, on a card's menu, talks\./);
      await j.revealPhone("Hardware");
      await j.phoneShot("phone-hold-off");
      await j.revealPhone("Settings");
      await j.phoneShot("phone-rest-after-talk");
      await j.press("click");
      await j.choose(/^Working$/);
      await j.choose(/rotate staging certs/);
      await j.see(/infra: rotate staging certs/);
      await j.press("click");
      await j.choose(/^Talk$/);
      const voicePage = await j.see(/steer -> infra: rotate staging certs +REC[\s\S]*Tap when done\. Double tap cancels\./);
      if (/hold/i.test(voicePage)) throw new Error(`the voice page offers a hold: ${voicePage}`);
      await j.shot("voice-by-talk-row");
      await j.press("double_click");
      await j.see(/^Talk$/m);
      await j.press("double_click");
      await j.see(/infra: rotate staging certs/);
      await j.press("long_press");
      await j.see(/steer -> infra: rotate staging certs +REC/);
      await j.shot("hold-still-talks");
      await j.press("long_press_release");
      await j.press("double_click");
      await j.see(/infra: rotate staging certs/, 15_000);
    },
  };
}

export const holdOffText = holdOff("text");
export const holdOffList = holdOff("list");
