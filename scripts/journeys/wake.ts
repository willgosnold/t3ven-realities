// Wake phrases: on a working thread's screen, a hold and "Hey T-3PO, start a new thread..." turn
// the strip from the thread to T-3PO once the name is heard, by the quick words or else the final,
// the phrase leaves the words, and a tap sends the rest to T-3PO, never the thread. The phone page lists the phrases and adds one.
import type { Journey } from "../lib/journey.ts";

export const wake: Journey = {
  feature: "wake",
  scenario: "working",
  ear: true,
  async run(j) {
    await j.see(/1 agent working/);
    await j.press("click");
    await j.choose(/^Working$/);
    await j.choose(/rotate staging certs/);
    await j.see(/infra: rotate staging certs/);
    await j.press("long_press");
    await j.see(/^steer -> infra: rotate staging certs +REC\n[\s\S]*Listening\.\.\./);
    await j.shot("before-address");
    j.say("ear/fixtures/hey-t3po-new-thread.wav");
    // The strip turns with the first words that carry the name. Moonshine's quick words do not
    // always carry it (docs/WAKE.md); the final always does, before anything can send.
    await j.see(/^-> T-3PO/, 15_000);
    await j.shot("address-heard");
    j.note(`= the strip turned while recording: ${j.glassesHistorySince().some((p) => /^-> T-3PO +REC/.test(p))}`);
    await j.wait(3_000);
    await j.press("long_press_release");
    await j.see(/^-> T-3PO\n[\s\S]*start a new thread[\s\S]*Tap sends\. Double tap cancels\./, 15_000);
    if (/T-?3 ?PO|tee three/i.test(j.screen().split("\n").slice(1).join("\n"))) throw new Error(`the phrase stayed in the words: ${j.screen()}`);
    await j.shot("confirm-to-t3po");
    await j.press("click");
    await j.server(/message\.dispatch on T-3PO: "start a new thread/i);
    await j.server(/launch fix the oauth redirect in proj-web by T-3PO/, 15_000);
    await j.never(/message\.dispatch on rotate staging certs/);

    await j.revealPhone("Wake phrases");
    await j.seePhone(/Wake phrases[\s\S]*Hey T-3PO[\s\S]*T-3PO/i);
    await j.fillPhone("Add a phrase", "Hey Jarvis");
    await j.tapPhone("Add");
    await j.seePhone(/Wake phrases[\s\S]*Hey Jarvis/i);
    await j.server(/wake set 3 phrases/);
    await j.phoneShot("wake-phrases");
  },
};
