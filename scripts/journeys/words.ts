// Words: the lexicon on the phone page, and on the glasses. The ear knows an invented lexicon
// (ear/fixtures/demo-lexicon.json). The phone shows it and takes a new word with its sounds-like
// spellings; then a voice says a lexicon name the recogniser writes wrong ("CEO Mara"), and the
// voice page shows it spelled right.
import type { Journey } from "../lib/journey.ts";

export const words: Journey = {
  feature: "words",
  scenario: "working",
  ear: true,
  lexicon: "ear/fixtures/demo-lexicon.json",
  async run(j) {
    await j.see(/1 agent working/);
    await j.revealPhone("Settings");
    await j.phoneShot("settings-link");
    await j.tapPhone("See words");
    await j.seePhone(/Xiomara[\s\S]*Guessed from synthetic voices[\s\S]*Listens for .CEO Mara/);
    await j.phoneShot("words");
    await j.fillPhone("Word", "Grafana");
    await j.fillPhone("Sounds like", "graph ana, graffana");
    await j.revealPhone("Add a word");
    await j.phoneShot("add-word");
    await j.tapPhone("Add");
    await j.seePhone(/Grafana\s+You added it\s+Listens for .graph ana., .graffana./);
    await j.phoneShot("word-added");
    await j.tapPhone("Back");

    await j.press("click");
    await j.choose(/^Working$/);
    await j.choose(/rotate staging certs/);
    await j.see(/infra: rotate staging certs/);
    await j.press("long_press");
    await j.see(/steer -> infra: rotate staging certs +REC/);
    // The recogniser alone writes "Ask CEO Mara to check the staging certs."
    j.say("ear/fixtures/xiomara-staging-certs.wav");
    await j.see(/^Ask Xiomara to check the staging certs[\s\S]*Tap sends\./m, 20_000);
    await j.shot("lexicon-word");
    await j.press("click");
    await j.server(/message\.dispatch on rotate staging certs: "Ask Xiomara/);
  },
};
