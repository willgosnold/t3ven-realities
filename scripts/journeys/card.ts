// A card and its menu: the PR facts line, the rows the facts call for, Snooze and Settle.
import type { Journey } from "../lib/journey.ts";

export const card: Journey = {
  feature: "card",
  scenario: "facts",
  async run(j) {
    await j.see(/^1\/2 +done[\s\S]*web: drop the legacy invoice page\nPR #31 checks fail +\+8 -412 +9 files/);
    await j.shot("red-card-facts");
    await j.press("click");
    // As text the row that sends sits above Open, the cursor on Open; as a list Open is first.
    await j.see(/^(Fix the checks\nOpen|Open\nFix the checks)\nTalk\nSnooze\nSettle/m);
    if (j.cursorRow() !== null && j.cursorRow() !== "Open") throw new Error(`the menu opened on ${j.cursorRow()}, not Open`);
    await j.shot("red-card-menu");
    await j.choose(/^Snooze$/);
    await j.see(/1 hour\n3 hours\nTomorrow/);
    await j.shot("snooze-choices");
    await j.choose(/^1 hour$/);
    const snooze = await j.server(/thread\.snooze on drop the legacy invoice page: "(.+)"/);
    const ahead = Date.parse(/: "(.+)"$/.exec(snooze)![1]!) - Date.now();
    if (Math.abs(ahead - 3_600_000) > 60_000) throw new Error(`snoozed until ${Math.round(ahead / 60_000)} min from now, not 1 hour`);
    await j.saw(/Snoozed/);
    await j.see(/^1\/1 +done[\s\S]*PR #12 checks pass +\+120 -30 +4 files/);
    await j.shot("snoozed-next-card");
    await j.press("click");
    await j.see(/^(Merge it\nOpen|Open\nMerge it)$/m);
    await j.shot("green-card-menu");
    await j.choose(/^Merge it$/);
    await j.server(/message\.dispatch on add retry to the webhook sender: "Merge it/);
    await j.saw(/Sent/);
    await j.see(/End of the deck|PR #12 merged/, 20_000);
    if (/End of the deck/.test(j.screen())) await j.press("up");
    await j.see(/^1\/1 +done[\s\S]*PR #12 merged/);
    await j.shot("merged-card");
    await j.press("click");
    await j.choose(/^Settle$/);
    await j.server(/thread\.settle on add retry to the webhook sender/);
    await j.see(/All clear/);
    await j.shot("settled-all-clear");
  },
};
