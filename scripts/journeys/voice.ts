// Voice: hold on a working thread, speak, see the words, release, confirm, and steer it.
import type { Journey } from "../lib/journey.ts";

export const voice: Journey = {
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
    j.say("ear/fixtures/run-tests-commit.wav");
    await j.see(/REC\n(?!Listening)\S+ \S+ \S+/, 10_000);
    await j.shot("listening-words");
    await j.wait(5_000);
    await j.press("long_press_release");
    await j.see(/Tap sends\. Double tap cancels\./, 15_000);
    await j.shot("confirm");
    await j.press("click");
    await j.server(/message\.dispatch on rotate staging certs: "[^"]*test/i);
    await j.saw(/Steered/);
    await j.saw(/^You: Run the tests again/m, 10_000);
    await j.shot("steered-reply");
  },
};
