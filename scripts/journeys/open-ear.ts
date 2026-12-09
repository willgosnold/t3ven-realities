// The open ear on the glasses: with the hardware answer `Mic can stay open` flipped on, the awake
// display listens with no hold and says so on the strip (`mic`, the word until the glyphs answer allows the dot). Speech that starts with "Hey
// T-3PO" opens a take for T-3PO, from the deck and from a thread's screen; speech without it
// changes nothing; rest closes the mic and the mark goes.
import type { Journey } from "../lib/journey.ts";

export const openEar: Journey = {
  feature: "open-ear",
  scenario: "working",
  ear: true,
  query: "rest=25",
  async run(j) {
    await j.see(/1 agent working/);
    if (/\bmic$/m.test(j.screen().split("\n")[0]!)) throw new Error("the strip shows the mark before the hardware answer allows an open mic");
    await j.revealPhone("Hardware");
    await j.togglePhone("Mic can stay open");
    await j.see(/^.*\bmic\n/, 10_000);
    await j.shot("deck-listening");
    await j.revealPhone("Listen for T-3PO");
    await j.seePhone(/Listen for T-3PO while the display is awake[\s\S]*other people's speech near you streams to bob and is discarded there/i);
    await j.phoneShot("listen-setting");

    j.say("ear/fixtures/hey-t3po-new-thread.wav");
    await j.see(/^-> T-3PO/, 20_000);
    await j.shot("deck-woke");
    await j.see(/^-> T-3PO\n[\s\S]*start a new thread[\s\S]*Tap sends\. Double tap cancels\./, 20_000);
    await j.shot("deck-confirm");
    await j.press("click");
    await j.server(/message\.dispatch on T-3PO: "start a new thread/i);

    await j.see(/^.*\bmic\n/, 10_000);
    await j.press("click");
    await j.choose(/^Working$/);
    await j.choose(/rotate staging certs/);
    await j.see(/^infra: rotate staging certs.*\bmic\n/);
    j.say("ear/fixtures/run-tests-commit.wav");
    await j.wait(9_000);
    await j.see(/^infra: rotate staging certs.*\bmic\n/);
    await j.never(/message\.dispatch on rotate staging certs/, 1_000);
    await j.shot("thread-no-name-nothing");

    j.say("ear/fixtures/hey-t3po-new-thread.wav");
    await j.see(/^-> T-3PO/, 20_000);
    await j.shot("thread-woke");
    await j.press("double_click");
    await j.see(/^infra: rotate staging certs.*\bmic\n/, 10_000);

    // Back to Now, which rests after 25 s with no input (a working ticker waits four times longer):
    // the mic closes and the mark goes.
    await j.press("double_click");
    await j.press("double_click");
    await j.see(/^Now\b/);
    await j.gone(/\bmic\n/, 40_000);
    await j.shot("resting-no-mark");
  },
};
