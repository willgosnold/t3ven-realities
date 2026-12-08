// The Now deck: cards in attention order, swiping, the base card, and the Working list.
import type { Journey } from "../lib/journey.ts";

export const now: Journey = {
  feature: "now",
  scenario: "all",
  async run(j) {
    await j.see(/^1\/\d+ +asked/);
    await j.shot("question-first");
    await j.press("down");
    await j.see(/^2\/\d+ +asked for OK/);
    // The card after the one on screen is read ahead, so a swipe lands on its reply, never Loading.
    await j.wait(2_000);
    await j.press("down");
    await j.see(/^3\/\d+ +failed[\s\S]*\nx /);
    if (j.glassesHistorySince().some((t) => /^3\/[\s\S]*Loading\.\.\./.test(t))) throw new Error("the third card showed Loading... after the swipe");
    await j.shot("failed-third");
    await j.press("up");
    await j.see(/^2\/\d+ +asked for OK/);
    for (let i = 0; i < 20 && !/End of the deck/.test(j.screen()); i++) await j.press("down");
    await j.see(/\d+ waiting[\s\S]*End of the deck[\s\S]*\d agents? working/);
    await j.shot("base-card");
    await j.press("click");
    await j.see(/Talk to T-3PO\nWorking/);
    await j.shot("base-menu");
    await j.choose(/^Working$/);
    await j.see(/rotate staging certs/);
    await j.shot("working-list");
    await j.press("double_click");
    await j.see(/^Talk to T-3PO$/m);
    await j.press("double_click");
    await j.see(/End of the deck/);
  },
};
