// The first-day check: started from the phone page, one step per guess, ending with the switches
// set and the table to paste. In the simulator everything arrives and every paint is quick; in
// pocket, two simulated bad cases (releases dropped, rebuilds a second late) give it something
// to find.
import type { Driver, Journey } from "../lib/journey.ts";

const TITLES = { hold: "Hold reaches the app", release: "Letting go arrives", rebuild: "Page rebuilds are quick", update: "Text updates are quick" };

/** The phone's Last check line says each of these, in any order. */
const found = (want: Record<keyof typeof TITLES, boolean>) =>
  new RegExp(`Last check(?=[\\s\\S]*${Object.entries(want).map(([k, v]) => `${TITLES[k as keyof typeof TITLES]}: ${v ? "yes" : "no"}\\.`).join(")(?=[\\s\\S]*")})`);

/** From the phone's button to the done page. `release` and `rebuilds` say what the check should find. */
async function check(j: Driver, found: { release: boolean; rebuildQuick: boolean }) {
  await j.tapPhone("Run the check");
  await j.see(/First-day check[\s\S]*Six steps, about a minute/);
  await j.shot("check-intro");
  await j.press("click");
  await j.see(/1\/6 Hold[\s\S]*Hold the ring for a second/);
  await j.shot("check-hold");
  await j.press("long_press");
  await j.saw(/2\/6 Release[\s\S]*Now let go/);
  await j.press("long_press_release");
  await j.see(/3\/6 Rebuild[\s\S]*Timing page rebuilds/, 8_000);
  await j.shot("check-rebuild");
  await j.see(/4\/6 Update[\s\S]*Timing text updates/, 15_000);
  await j.see(/5\/6 Glyphs[\s\S]*Is line 2 whole/, 15_000);
  await j.shot("check-glyphs");
  await j.choose(/^Yes, line 2 is whole$/);
  await j.see(/6\/6 Brightness[\s\S]*Yes, dimmer/);
  await j.shot("check-levels");
  await j.choose(/^Yes, dimmer$/);
  const yes = (b: boolean) => (b ? "yes" : "no");
  await j.see(new RegExp(`Hold yes +Release ${yes(found.release)} +Rebuild quick ${yes(found.rebuildQuick)}[\\s\\S]*The switches are set`));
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
    await check(j, { release: true, rebuildQuick: true });
    await j.see(/^1\/2 +done/);
    await j.seePhone(found({ hold: true, release: true, rebuild: true, update: true }));
    await j.revealPhone("Hardware");
    await j.phoneShot("phone-switches-set");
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
    await check(j, { release: false, rebuildQuick: false });
    await j.see(/^1\/2 +done/);
    await j.tapPhone("Settings");
    await j.seePhone(found({ hold: true, release: false, rebuild: false, update: true }));
    await j.revealPhone("Hardware");
    await j.phoneShot("phone-switches-set");
  },
};
