// T-3PO: speak on the base card, the concierge thread is found or made, and the words go to it.
import type { Journey } from "../lib/journey.ts";

export const t3po: Journey = {
  feature: "t3po",
  scenario: "working",
  ear: true,
  async run(j) {
    await j.see(/All clear[\s\S]*1 agent working/);
    await j.press("click");
    await j.choose(/^Talk to T-3PO$/);
    await j.see(/-> T-3PO/);
    j.say("ear/fixtures/new-thread-oauth.wav");
    await j.see(/Tap sends\. Double tap cancels\./, 30_000);
    await j.shot("confirm-to-t3po");
    await j.press("click");
    await j.server(/launch T-3PO in proj-scratch/, 15_000);
    await j.server(/thread\.pin on T-3PO/);
    await j.server(/message\.dispatch on T-3PO: "Start a new thread/);
    await j.saw(/Started|Sent/);
    await j.press("double_click");
    await j.server(/launch fix the oauth redirect in proj-web by T-3PO/);
    await j.see(/^1\/1 +done[\s\S]*T-3PO[\s\S]*Started: fix the oauth redirect\nin web/, 20_000);
    await j.shot("t3po-card");
  },
};
