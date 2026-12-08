// The thread screen: the live ticker while it works, Interrupt from Actions, the reply paged.
import type { Journey } from "../lib/journey.ts";

export const thread: Journey = {
  feature: "thread",
  scenario: "streaming",
  speed: 3,
  async run(j) {
    await j.see(/All clear[\s\S]*1 agent working/);
    await j.press("click");
    await j.choose(/^Working$/);
    await j.choose(/refactor billing/);
    await j.see(/web: refactor billing +> [\s\S]*(Read|Edit|Run)/);
    await j.shot("ticker");
    await j.changes(10_000);
    await j.shot("ticker-moved");
    await j.press("click");
    await j.see(/^Talk\nInterrupt\nQuick reply\nSettle/m);
    await j.shot("actions-working");
    await j.choose(/^Interrupt$/);
    await j.server(/thread\.stop on refactor billing/);
    await j.saw(/Stopped/);
    await j.shot("interrupted");
  },
};

/** A finished thread's reply, outcome first, paged by swipes. */
export const reply: Journey = {
  feature: "thread",
  scenario: "finished",
  async run(j) {
    await j.see(/api: fix the oauth/);
    await j.press("click");
    await j.choose(/^Open$/);
    await j.see(/redirect loop fixed\.\nThe callback kept the old state param\./);
    await j.shot("reply-hud-first");
    await j.press("down");
    await j.see(/replay/);
    await j.shot("reply-page-2");
    await j.press("double_click");
    await j.see(/^\d\/\d +done/);
  },
};
