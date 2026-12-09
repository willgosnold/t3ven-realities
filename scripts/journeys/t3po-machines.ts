// T-3PO across machines: words on bob's base card name the laptop, and T-3PO, which lives on bob,
// starts the work there over bob's link. Its reply says where. The new thread's card comes from the
// laptop and names it. Undo on T-3PO's card takes the thread back on the laptop, not on bob.
import { writeFileSync } from "node:fs";
import type { Journey } from "../lib/journey.ts";

const LOGIN = "you@example.com";

export const t3poMachines: Journey = {
  feature: "t3po",
  scenario: "working",
  // The dev session keeps the ear; bob's label is then its address, 127.0.0.1.
  query: "rest=never",
  tailnet: LOGIN,
  ear: true,
  async run(j) {
    const port = String(20_000 + Math.floor(Math.random() * 20_000));
    j.background("laptop", ["scripts/fake-t3.ts", "working", "--machine", "elitebook", "--port", port], {});
    await j.logged("laptop", /fake T3 \(working\) on/);
    writeFileSync(j.linksFile(), JSON.stringify([{ id: "env-elitebook", label: "elitebook", urls: [`http://127.0.0.1:${port}`] }]));
    j.note(`> bob links to elitebook at http://127.0.0.1:${port}`);
    await j.reload();
    await j.logged("laptop", /pair accepted/);
    await j.see(/All clear[\s\S]*2 agents working/, 20_000);

    await j.press("click");
    await j.choose(/^Talk to T-3PO$/);
    j.say("ear/fixtures/new-thread-elitebook.wav");
    await j.see(/Tap sends\. Double tap cancels\./, 30_000);
    await j.shot("words-name-the-laptop");
    await j.press("click");
    await j.server(/launch fix the oauth redirect on elitebook by T-3PO/, 20_000);
    await j.logged("laptop", /launch fix the oauth redirect in elitebook-proj-rig for [^\n]*T-3PO on another machine/);
    await j.never(/launch fix the oauth redirect in proj-/, 1000);
    await j.press("double_click");

    // The launched thread's card comes from the laptop, and leads the deck: it asks a question.
    await j.see(/^1\/2 +[^\n]*elitebook[^\n]*\n[\s\S]*rig: fix the oauth redirect[\s\S]*Keep the redirect on \/callback/, 30_000);
    await j.shot("launched-card-on-elitebook");
    // T-3PO's reply names the machine, and its card is bob's.
    await j.press("down");
    await j.see(/^2\/2 +[^\n]*127\.0\.0\.1[^\n]*\n[\s\S]*T-3PO[\s\S]*Started: fix the oauth redirect\nin rig on elitebook/, 20_000);
    await j.shot("t3po-says-elitebook");
    await j.press("click");
    await j.see(/^Undo\n/m, 10_000);
    await j.choose(/^Undo$/);
    await j.saw(/Undoing/);
    await j.logged("laptop", /command thread\.stop on fix the oauth redirect/);
    await j.logged("laptop", /command thread\.archive on fix the oauth redirect/);
    await j.never(/thread\.archive on fix the oauth redirect/, 1000);
    await j.see(/^1\/1 +done[\s\S]*T-3PO[\s\S]*Undone: fix the oauth redirect on elitebook/, 15_000);
    await j.gone(/rig: fix the oauth redirect/);
    await j.shot("undone-on-elitebook");
  },
};
