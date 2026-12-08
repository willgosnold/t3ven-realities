// Wake phrases in pocket: on a thread's screen, typed words go to the thread as today, and typed
// words that start with "Hey T-3PO" show `-> T-3PO` without the phrase, and a tap sends them there.
import type { Journey } from "../lib/journey.ts";

export const wakePocket: Journey = {
  feature: "wake",
  surface: "pocket",
  scenario: "working",
  async run(j) {
    await j.see(/1 agent working/);
    await j.press("click");
    await j.choose(/^Working$/);
    await j.choose(/rotate staging certs/);
    await j.see(/infra: rotate staging certs/);
    await j.type("also check the staging certs");
    await j.see(/^steer -> infra: rotate staging certs\n[\s\S]*also check the staging certs[\s\S]*Tap sends/);
    await j.shot("typed-to-thread");
    await j.press("click");
    await j.server(/message\.dispatch on rotate staging certs: "also check the staging certs"/);
    await j.see(/infra: rotate staging certs/);
    await j.type("Hey T-3PO, what is running?");
    await j.see(/^-> T-3PO\nwhat is running\?[\s\S]*Tap sends/);
    await j.shot("typed-to-t3po");
    await j.press("click");
    await j.server(/message\.dispatch on T-3PO: "what is running\?"/);
    await j.never(/message\.dispatch on rotate staging certs: "Hey/);
  },
};
