// Voice on T3 Code's own speech: hold on a working thread, speak, see T3's words, and see the
// take end by itself once the words stop changing (T3 has no end of speech; the adapter's own),
// the raw final, then T3's cleanup replace it. A tap steers the thread with what is shown.
import type { Journey } from "../lib/journey.ts";

export const voiceT3: Journey = {
  feature: "voice",
  scenario: "working",
  ear: true,
  query: "speech=t3&correctedBy=t3",
  async run(j) {
    await j.see(/1 agent working/);
    await j.press("click");
    await j.choose(/^Working$/);
    await j.choose(/rotate staging certs/);
    await j.see(/infra: rotate staging certs/);
    await j.press("long_press");
    await j.see(/steer -> infra: rotate staging certs +REC/);
    await j.server(/voice start with \d+ custom words/);
    j.say("ear/fixtures/run-tests-commit.wav");
    await j.see(/REC\n(?!Listening)run the \S+/, 10_000);
    await j.shot("t3-listening-words");
    await j.see(/run the tests again and commit if they pass[\s\S]*Tap sends\. Double tap cancels\./, 10_000);
    await j.shot("t3-raw-final");
    await j.server(/voice finished: "run the tests again and commit if they pass"/);
    await j.server(/voice cleanup/);
    await j.see(/Run the tests again and commit if they pass\.[\s\S]*Tap sends\./, 5_000);
    await j.shot("t3-cleaned");
    await j.press("click");
    await j.server(/message\.dispatch on rotate staging certs: "Run the tests again and commit if they pass\./);
    await j.saw(/Steered/);
  },
};
