// T-3PO's Undo: its card offers Undo while a thread it launched still works, and a tap archives it.
import type { Journey } from "../lib/journey.ts";

export const t3poUndo: Journey = {
  feature: "t3po",
  scenario: "working",
  ear: true,
  async run(j) {
    await j.see(/All clear[\s\S]*1 agent working/);
    await j.press("click");
    await j.choose(/^Talk to T-3PO$/);
    j.say("ear/fixtures/new-thread-oauth.wav");
    await j.see(/Tap sends\. Double tap cancels\./, 30_000);
    await j.press("click");
    await j.server(/message\.dispatch on T-3PO: "Start a new thread/, 15_000);
    await j.press("double_click");
    await j.see(/T-3PO/, 20_000);
    await j.press("click");
    await j.see(/^Undo$/m, 10_000);
    await j.shot("undo-row");
    await j.choose(/^Undo$/);
    await j.saw(/Undoing|Undone/);
    await j.server(/thread\.archive on /);
    await j.shot("undone");
  },
};
