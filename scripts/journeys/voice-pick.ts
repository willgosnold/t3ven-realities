// The speech engine, picked on the phone page: a take on the ear (the default) never reaches T3's
// speech; Speech to text set to T3 Code on the Models section, the next take streams to T3's
// /ws/voice; and Corrected by, shown only then, picks T3's cleanup for the take after.
import type { Journey } from "../lib/journey.ts";

export const voicePick: Journey = {
  feature: "voice",
  scenario: "working",
  ear: true,
  async run(j) {
    await j.see(/1 agent working/);
    await j.revealPhone("Speech to text");
    await j.seePhone(/Speech to text\s*The ear: 3\.4% word errors[^\n]*\n?T3 Code: 5\.2%[\s\S]*one take at a time/);
    await j.phoneShot("speech-ear");
    await j.press("click");
    await j.choose(/^Working$/);
    await j.choose(/rotate staging certs/);
    await j.see(/infra: rotate staging certs/);

    await j.press("long_press");
    await j.see(/steer -> infra: rotate staging certs +REC/);
    j.say("ear/fixtures/run-tests-commit.wav");
    await j.see(/[Rr]un the tests again and commit if they pass[\s\S]*Tap sends\./, 15_000);
    await j.never(/voice start/, 1000);
    await j.press("double_click");
    await j.see(/infra: rotate staging certs/);

    await j.fillPhone("Speech to text", "t3");
    await j.seePhone(/Corrected by/);
    await j.phoneShot("speech-t3");
    await j.fillPhone("Corrected by", "t3");
    await j.seePhone(/T3's own cleanup takes 2\.0 to 2\.4 s, so it misses the 1\.5 s cutoff today/);
    await j.phoneShot("speech-t3-cleanup");

    await j.press("long_press");
    await j.see(/steer -> infra: rotate staging certs +REC/);
    await j.server(/voice start with \d+ custom words/);
    j.say("ear/fixtures/run-tests-commit.wav");
    await j.see(/run the tests again and commit if they pass[\s\S]*Tap sends\./, 15_000);
    await j.server(/voice cleanup/);
    await j.shot("t3-take");
  },
};
