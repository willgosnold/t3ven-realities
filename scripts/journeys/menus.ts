// Menus painted as text: the cursor marks a row, a swipe moves it, a tap does that row, and
// opening, moving, closing, resting and waking are all text updates. The page is never rebuilt
// after the first, and a cold start brings the menu back. The other journeys drive each menu's
// rows; this one drives the cursor.
import type { Driver, Journey } from "../lib/journey.ts";

/** Waits up to 2 s for the text menu's cursor to be on `row`. */
export async function cursorOn(j: Driver, row: string) {
  for (let i = 0; i < 20 && j.cursorRow() !== row; i++) await j.wait(100);
  if (j.cursorRow() !== row) throw new Error(`the cursor is on ${j.cursorRow()}, not ${row}`);
  j.note(`= cursor on ${row}`);
}

export const menus: Journey = {
  feature: "menus",
  scenario: "all",
  query: "menus=text&rest=10",
  async run(j) {
    await j.see(/^1\/\d+ +asked/);
    const first = j.rebuilds();
    await j.press("click");
    await j.see(/^Answer\nTalk\nSnooze\nSettle/m);
    await cursorOn(j, "Answer");
    await j.shot("card-menu-cursor-first");
    await j.press("down");
    await cursorOn(j, "Talk");
    await j.press("down", "down", "down");
    await cursorOn(j, "Settle");
    await j.shot("card-menu-cursor-last");
    await j.press("up");
    await cursorOn(j, "Snooze");
    await j.see(/^(\d+ waiting)?\s*$/, 20_000);
    await j.shot("resting-over-menu");
    await j.press("click");
    await j.see(/^Answer\nTalk\nSnooze\nSettle/m);
    await cursorOn(j, "Snooze");
    await j.shot("woke-cursor-kept");
    await j.press("click");
    await j.see(/^1 hour\n3 hours\nTomorrow/m);
    await cursorOn(j, "1 hour");
    await j.press("double_click", "double_click");
    await j.see(/^1\/\d+ +asked/);
    for (let i = 0; i < 20 && !/End of the deck/.test(j.screen()); i++) await j.press("down");
    await j.press("click");
    await j.see(/Talk to T-3PO\nWorking/);
    await j.choose(/^Working$/);
    await j.see(/rotate staging certs/);
    await j.shot("working-cursor");
    // By name, not by place: the working list is ordered by when each run started, which moves.
    await j.choose(/rotate staging certs/);
    await j.gone(/^Working/);
    await j.see(/rotate staging certs/);
    await j.shot("opened-from-working");
    await j.press("double_click", "double_click", "double_click");
    await j.see(/End of the deck/);
    if (j.rebuilds() !== first) throw new Error(`the page was rebuilt ${j.rebuilds() - first} times after the first paint`);
    j.note(`= no rebuild after the first paint (${first} at start)`);
    // Every wake can be a cold start: the menu comes back, its cursor on the first row.
    for (let i = 0; i < 20 && !/^1\/\d+ +asked/.test(j.screen()); i++) await j.press("up");
    await j.press("click");
    await j.see(/^Answer\nTalk\nSnooze\nSettle/m);
    await j.reload();
    await j.see(/^Answer\nTalk\nSnooze\nSettle/m, 30_000);
    await cursorOn(j, "Answer");
    await j.shot("menu-after-cold-start");
  },
};
