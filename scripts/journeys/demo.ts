// The demo clip's story, filmed (scripts/demo-overlay.ts): a thread works, finishes, and its card
// arrives; a tap opens the menu, a swipe puts the cursor on T3's suggestion, a tap sends it, and the
// thread works again. Gestures are spaced as a person makes them, and nothing waits on a timer
// the app does not have.
import type { Journey } from "../lib/journey.ts";

export const demo: Journey = {
  feature: "demo",
  scenario: "demo",
  digest: "down",
  query: "rest=never",
  async run(j) {
    await j.see(/1 agent working/, 60_000);
    const stop = j.film();
    await j.wait(2_000);
    await j.see(/^1\/1 +done[\s\S]*Dark mode is in\./, 60_000);
    j.mark("card");
    await j.wait(1_700);
    await j.press("click");
    await j.see(/^Send "commit and open a PR"\nOpen\nTalk/m);
    await j.press("up");
    if (j.cursorRow() !== 'Send "commit and open a PR"') throw new Error(`the cursor is on ${j.cursorRow()}, not the suggestion`);
    await j.press("click");
    await j.server(/message\.dispatch on add dark mode to settings: "commit and open a PR"$/);
    await j.saw(/Sent/);
    await j.see(/1 agent working/, 10_000);
    await j.wait(3_000);
    await stop();
    await j.shot("working-again");
  },
};
