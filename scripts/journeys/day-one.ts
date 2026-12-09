// The first-day check: started from the phone page, one step per guess, ending with the switches
// set and the table to paste. In the simulator everything arrives and every paint is quick; in
// pocket, two simulated bad cases (releases dropped, rebuilds a second late) give it something
// to find.
import type { Driver, Journey } from "../lib/journey.ts";

const TITLES = {
  hold: "Hold reaches the app",
  release: "Letting go arrives",
  rebuild: "Page rebuilds are quick",
  update: "Text updates are quick",
  swipeNext: "Swipes go the way Even says",
  swipeSteps: "A long swipe moves further",
  openMic: "Mic can stay open",
};

/** The phone's Last check line says each of these, in any order. */
const found = (want: Record<keyof typeof TITLES, boolean>) =>
  new RegExp(`Last check(?=[\\s\\S]*${Object.entries(want).map(([k, v]) => `${TITLES[k as keyof typeof TITLES]}: ${v ? "yes" : "no"}\\.`).join(")(?=[\\s\\S]*")})`);

/**
 * From the phone's button to the done page. `found` says what the check should find. `long` is
 * one long swipe as the surface can send it: the simulator's burst, pocket's drag.
 */
async function check(j: Driver, found: { release: boolean; rebuildQuick: boolean; openMic: boolean }, long: () => Promise<void>, talk = false) {
  await j.tapPhone("Run the check");
  await j.see(/First-day check[\s\S]*Eight steps, about two minutes/);
  await j.shot("check-intro");
  await j.press("click");
  await j.see(/1\/8 Hold[\s\S]*Hold the ring for a second/);
  await j.shot("check-hold");
  await j.press("long_press");
  await j.saw(/2\/8 Release[\s\S]*Now let go/);
  await j.press("long_press_release");
  await j.see(/3\/8 Rebuild[\s\S]*Timing page rebuilds/, 8_000);
  await j.shot("check-rebuild");
  await j.see(/4\/8 Update[\s\S]*Timing text updates/, 15_000);
  await j.see(/5\/8 Glyphs[\s\S]*Is line 2 whole/, 15_000);
  // The page is the bridge's before the simulator has drawn it: the shot is the evidence that the font draws line 2.
  await j.wait(800);
  await j.shot("check-glyphs");
  await j.choose(/^Yes, line 2 is whole$/);
  await j.see(/6\/8 Brightness[\s\S]*Yes, dimmer/);
  await j.shot("check-levels");
  await j.choose(/^Yes, dimmer$/);
  // Three short swipes send one event each; three long ones a burst each.
  await j.see(/7\/8 Swipe[\s\S]*Swipe towards the next line[\s\S]*Short swipes: 0 of 3/);
  await j.shot("check-swipe");
  await j.press("down", "down", "down");
  await j.see(/Now three long swipes the same way[\s\S]*Long swipes: 0 of 3/);
  for (let i = 0; i < 3; i++) await long();
  // The mic step holds the mic open a minute and counts what arrives.
  await j.see(/8\/8 Mic[\s\S]*The mic stays open for a minute[\s\S]*of 600 frames so far/);
  await j.shot("check-mic");
  // Speech for the minute, as the step asks: the simulator sends no frames for silence.
  if (talk) for (let i = 0; i < 14; i++) (j.say("ear/fixtures/run-tests-commit.wav"), await j.wait(4_500));
  const yes = (b: boolean) => (b ? "yes" : "no");
  await j.see(new RegExp(`Hold yes +Release ${yes(found.release)} +Rebuild quick ${yes(found.rebuildQuick)}[\\s\\S]*Swipe as Even yes +Long swipe further yes\\nOpen mic ${yes(found.openMic)}[\\s\\S]*The switches are set`), 75_000);
  await j.shot("check-done");
  await j.press("click");
}

export const dayOne: Journey = {
  feature: "day-one",
  scenario: "finished",
  // The simulator hangs for good on a hold without its mic feeder, so this starts it.
  ear: true,
  async run(j) {
    await j.see(/^1\/2 +done/);
    await j.seePhone(/Hardware[\s\S]*Hold reaches the app/i);
    // The simulator passes on about 70% of real-time audio (414 of 600 frames in a minute of speech), so its mic answer is no.
    await check(j, { release: true, rebuildQuick: true, openMic: false }, () => j.burst("down", 3, 80), true);
    await j.see(/^1\/2 +done/);
    await j.seePhone(found({ hold: true, release: true, rebuild: true, update: true, swipeNext: true, swipeSteps: true, openMic: false }));
    await j.revealPhone("Hardware");
    await j.phoneShot("phone-switches-set");
    await j.revealPhone(TITLES.swipeNext);
    await j.phoneShot("phone-swipe-switches");
  },
};

export const dayOnePocket: Journey = {
  feature: "day-one",
  surface: "pocket",
  scenario: "finished",
  async run(j) {
    await j.see(/^1\/2 +done/);
    await j.tapPhone("Settings");
    await j.togglePhone("Drop releases");
    await j.fillPhone("Delay rebuilds", "1000");
    await j.revealPhone("Simulate");
    await j.phoneShot("simulate-two-bad-cases");
    await j.tapPhone("Back to the HUD");
    await check(j, { release: false, rebuildQuick: false, openMic: true }, () => j.drag(-190));
    await j.see(/^1\/2 +done/);
    await j.tapPhone("Settings");
    await j.seePhone(found({ hold: true, release: false, rebuild: false, update: true, swipeNext: true, swipeSteps: true, openMic: true }));
    await j.revealPhone("Hardware");
    await j.phoneShot("phone-switches-set");
  },
};
