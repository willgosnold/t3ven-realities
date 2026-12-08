// Voice, corrected: the raw final shows at once, the ear's correction replaces it in place a
// moment later (fillers dropped), and a tap sends what is shown. paints.txt has both pages.
import type { Journey } from "../lib/journey.ts";

export const voiceRevise: Journey = {
  feature: "voice",
  scenario: "working",
  ear: true,
  query: "hw=hold,release",
  async run(j) {
    await j.see(/1 agent working/);
    await j.press("click");
    await j.choose(/^Working$/);
    await j.choose(/rotate staging certs/);
    await j.see(/infra: rotate staging certs/);
    await j.press("long_press");
    await j.see(/steer -> infra: rotate staging certs +REC/);
    j.say("ear/fixtures/fillers-staging-certs.wav");
    await j.see(/REC\n(?!Listening)\S+ \S+ \S+/, 10_000);
    // The ear ends the take on the silence after the clip, so no release is needed.
    await j.see(/^Um,? so .*staging certs[\s\S]*Tap sends\./m, 15_000);
    await j.shot("raw-final");
    await j.see(/^So .*staging certs[\s\S]*Tap sends\./m, 5_000);
    await j.shot("revised");
    await j.press("click");
    await j.server(/message\.dispatch on rotate staging certs: "So /);
    await j.saw(/Steered/);
  },
};
