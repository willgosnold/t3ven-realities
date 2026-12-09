// The open ear in pocket, where the mic can stay open from the start: the strip shows the mic's dot, the
// page's own mic plays ear/fixtures/open-ear-pocket.wav once (8 s of quiet, "Run the tests
// again..." with no name, 3 s of quiet, then "Hey T-3PO, start a new thread..."). On a thread's
// screen the speech without the name changes nothing; the name opens a take for T-3PO.
import type { Journey } from "../lib/journey.ts";

export const openEarPocket: Journey = {
  feature: "open-ear",
  surface: "pocket",
  scenario: "working",
  ear: true,
  wav: "ear/fixtures/open-ear-pocket.wav",
  async run(j) {
    await j.see(/^.* \u25cf\n/, 15_000);
    await j.press("click");
    await j.choose(/^Working$/);
    await j.choose(/rotate staging certs/);
    await j.see(/^infra: rotate staging certs.* \u25cf\n/);
    await j.shot("thread-listening");
    await j.never(/message\.dispatch/, 9_000);
    await j.see(/^infra: rotate staging certs.* \u25cf\n/);
    await j.shot("thread-no-name-nothing");
    await j.see(/^-> T-3PO/, 20_000);
    await j.shot("thread-woke");
    await j.see(/^-> T-3PO\n[\s\S]*start a new thread[\s\S]*Tap sends\. Double tap cancels\./, 20_000);
    await j.shot("confirm");
    await j.press("click");
    await j.server(/message\.dispatch on T-3PO: "start a new thread/i);
    await j.never(/message\.dispatch on rotate staging certs/, 1_000);
  },
};
