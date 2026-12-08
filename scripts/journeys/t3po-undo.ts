// T-3PO's Undo: its card offers Undo while a thread it launched still works, above Open where the
// menu opens, and a tap stops and archives that thread. The card then reads Undone with its title.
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
    await j.server(/launch fix the oauth redirect in proj-web by T-3PO/, 15_000);
    await j.press("double_click");
    await j.see(/^1\/1 +done[\s\S]*T-3PO[\s\S]*Started: fix the oauth redirect/, 20_000);
    await j.press("click");
    await j.see(/^Undo\n/m, 10_000);
    if (j.cursorRow() !== null && j.cursorRow() !== "Open") throw new Error(`the menu opened on ${j.cursorRow()}, not Open`);
    await j.shot("undo-row");
    await j.choose(/^Undo$/);
    await j.saw(/Undoing/);
    await j.server(/thread\.stop on fix the oauth redirect/);
    await j.server(/thread\.archive on fix the oauth redirect/);
    await j.saw(/Undone/, 10_000);
    // The card stays, since settling T-3PO would unpin it, and says what was taken back.
    await j.see(/^1\/1 +done[\s\S]*T-3PO[\s\S]*Undone: fix the oauth redirect/, 10_000);
    if (/Started/.test(j.screen())) throw new Error("T-3PO's card still says Started after Undo");
    await j.shot("undone");
  },
};
