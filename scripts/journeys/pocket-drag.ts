// Pocket's pad on a long drag: a short swipe is one step, a longer one is a step for every stretch
// of travel, and dragging back in the same press steps back. The glasses cannot do this from the
// app: their scroll event carries a direction and no distance.
import type { Journey } from "../lib/journey.ts";

const card = (n: number): RegExp => new RegExp(`^${n}/\\d+ `);
const count = (screen: string): string | undefined => /^\d+\/(\d+) /.exec(screen)?.[1];

export const pocketDrag: Journey = {
  feature: "pocket-drag",
  surface: "pocket",
  scenario: "all",
  async run(j) {
    // The scenario's threads finish on their own for a while, and a new card moves the others along.
    await j.see(/^\d+\/\d+ /);
    for (let still = 0, last = ""; still < 5; still = count(j.screen()) === last ? still + 1 : 0, last = count(j.screen()) ?? "") await j.wait(1_000);
    for (let i = 0; i < 20 && !card(1).test(j.screen()); i++) await j.press("up");
    await j.see(card(1));
    await j.drag(-72);
    await j.see(card(2));
    await j.drag(-190);
    await j.see(card(5));
    await j.shot("three-steps-in-one-drag");
    await j.drag(190);
    await j.see(card(2));
    await j.drag(-190, 85);
    await j.see(card(4));
    await j.drag(107);
    await j.see(card(3));
    await j.drag(108);
    await j.see(card(1));
    await j.press("click");
    await j.see(/^Answer$/m);
    await j.drag(-110);
    await j.shot("menu-two-rows-in-one-drag");
  },
};
