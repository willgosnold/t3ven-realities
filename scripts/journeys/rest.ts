// Rest and peek: the glasses go dark, a thread that stops peeks for 5 s, a tap opens its card.
import type { Journey } from "../lib/journey.ts";

export const rest: Journey = {
  feature: "rest",
  scenario: "streaming",
  speed: 2,
  async run(j) {
    await j.see(/All clear[\s\S]*1 agent working/);
    await j.fillPhone("Rest after", "10000");
    await j.see(/^\s*$/, 20_000);
    await j.shot("rest-dark");
    // The peek names the thread and, at the right, its machine.
    await j.see(/^(\+ )?web: refactor billing +127\.0\.0\.1$/m, 70_000);
    await j.shot("peek");
    await j.press("click");
    await j.see(/^1\/1 +done[\s\S]*web: refactor billing[\s\S]*billing refactored/);
    await j.shot("peek-opened-card");
  },
};
