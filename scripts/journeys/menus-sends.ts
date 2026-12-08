// A tap sends only words the operator moved the cursor onto. A card's menu opens on Open, and
// T3's suggestion, arriving seconds after the menu opened, never puts its row under the cursor:
// as text the row lands above Open, one swipe up; as a list Open stays the first row, where every
// rebuild puts the highlight. A tap right after it lands opens the thread and sends nothing.
import type { Driver, Journey } from "../lib/journey.ts";

async function cursorOn(j: Driver, row: RegExp) {
  for (let i = 0; i < 20 && !row.test(j.cursorRow() ?? ""); i++) await j.wait(100);
  if (!row.test(j.cursorRow() ?? "")) throw new Error(`the cursor is on ${j.cursorRow()}, not ${row}`);
  j.note(`= cursor on ${j.cursorRow()}`);
}

function lateSuggestion(menus: "text" | "list"): Journey {
  return {
    feature: "menus",
    // The fake offers this card's suggestion 45 s after its run ends, some 15 s after the simulator is up: time to open the menu first.
    scenario: "late",
    // Never rest: the wait for the suggestion can outlast the 30 s default.
    query: `menus=${menus}&rest=never`,
    async run(j) {
      await j.see(/^1\/1 +done/, 60_000);
      await j.press("click");
      // Open right under the strip: no row that sends yet.
      await j.see(/^[^\n]*\nOpen\nTalk\nSnooze\nSettle/);
      if (menus === "text") await cursorOn(j, /^Open$/);
      await j.shot("menu-before-suggestion");
      const after = await j.see(menus === "text" ? /^Send ".*"\nOpen\nTalk/m : /^Open\nSend ".*"\nTalk/m, 45_000);
      j.note(`= the suggestion arrived: ${after.split("\n").find((l) => l.startsWith("Send"))}`);
      if (menus === "text") {
        await cursorOn(j, /^Open$/);
        await j.shot("suggestion-above-cursor-on-open");
        await j.press("up");
        await cursorOn(j, /^Send "/);
        await j.press("down");
        await cursorOn(j, /^Open$/);
      } else {
        await j.shot("suggestion-under-open-first");
      }
      await j.press("click");
      await j.gone(/^Talk\nSnooze\nSettle/m);
      await j.never(/message\.dispatch/);
      await j.shot("tap-opened-sent-nothing");
    },
  };
}

export const menusSends = lateSuggestion("text");
export const menusSendsList = lateSuggestion("list");
