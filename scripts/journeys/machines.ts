// Machines: one deck from two T3 servers. The fake T3 the app pairs with stands in for bob, and a
// second fake (--machine elitebook) for a laptop bob links to. bob's pocket service lists the link
// and mints a one-time credential; the app redeems it at the laptop and connects there itself. A
// card says which machine it is on while the deck holds two. `Merge it` on the laptop's card lands
// on the laptop and nowhere else. The laptop shut: its card leaves and the phone says since when.
// Opened again: the card comes back with no input.
import { writeFileSync } from "node:fs";
import type { Driver, Journey } from "../lib/journey.ts";

const LOGIN = "you@example.com";
const LAPTOP_CARD = /^\d\/3 +done[^\n]*elitebook[^\n]*\n[\s\S]*rig: bench the new kernel/;
/** The laptop's card with its reply read from the laptop. */
const LAPTOP_REPLY = /elitebook[^\n]*\n[\s\S]*rig: bench the new kernel[\s\S]*4% faster/;

/** Swipes back to the first card, then along the deck until `re` is on the glasses. */
async function swipeTo(j: Driver, re: RegExp) {
  for (let i = 0; i < 4 && !(await j.see(/^1\//, 500).then(() => true, () => false)); i++) await j.press("up");
  for (let i = 0; i < 4; i++) {
    if (await j.see(re, 1500).then(() => true, () => false)) return;
    await j.press("down");
  }
  await j.see(re);
}

function machines(surface: "pocket" | "simulator"): Journey {
  const pocket = surface === "pocket";
  const phone = async (j: Driver, re: RegExp, shot: string) => {
    if (pocket) await j.tapPhone("Settings");
    await j.seePhone(re, 45_000);
    if (pocket) await j.revealPhone("Machines");
    await j.phoneShot(shot);
    if (pocket) await j.tapPhone("Back to the HUD");
  };
  return {
    feature: "machines",
    surface,
    scenario: "finished",
    query: "dev=0&rest=never",
    tailnet: LOGIN,
    async run(j) {
      const port = String(20_000 + Math.floor(Math.random() * 20_000));
      const laptop = ["scripts/fake-t3.ts", "laptop", "--machine", "elitebook", "--port", port];
      await j.see(/^1\/2 +done[\s\S]*api: fix the oauth/);
      await j.shot("one-machine");
      j.background("laptop", laptop, {});
      await j.logged("laptop", /fake T3 \(laptop\) on/);
      writeFileSync(j.linksFile(), JSON.stringify([{ id: "env-elitebook", label: "elitebook", urls: [`http://127.0.0.1:${port}`] }]));
      j.note(`> bob links to elitebook at http://127.0.0.1:${port}`);
      // A cold start asks bob which machines it links to, as every wake does.
      await j.reload();
      await j.server(/machines: a credential for env-elitebook/);
      await j.logged("laptop", /pair accepted/);
      await j.see(/^\d\/3 +done[^\n]*fake T3[^\n]*\n/, 20_000);
      await j.shot("mixed-deck-bob-card");
      await swipeTo(j, LAPTOP_CARD);
      await j.see(LAPTOP_REPLY);
      await j.shot("mixed-deck-laptop-card");
      await phone(j, /Machines[\s\S]*fake T3[\s\S]*Live[\s\S]*elitebook[\s\S]*Connected/i, "machines-connected");

      await j.see(LAPTOP_CARD);
      await j.press("click");
      await j.choose(/^Merge it$/);
      await j.logged("laptop", /message to bench the new kernel: "Merge it"/);
      await j.never(/message to/, 2000);
      await j.saw(/Started|Steered/);

      await j.stop("laptop");
      await j.see(/^\d\/2 +done/, 45_000);
      await j.gone(/bench the new kernel/);
      await j.shot("laptop-asleep-deck");
      await phone(j, /elitebook[\s\S]*Asleep since \d/, "machines-asleep");

      j.background("laptop", laptop, {});
      await j.see(/^\d\/3 +done/, 45_000);
      await swipeTo(j, LAPTOP_CARD);
      await j.see(LAPTOP_REPLY);
      await j.shot("laptop-back");
      await phone(j, /elitebook[\s\S]*Connected/, "machines-back");
    },
  };
}

export const machinesSim = machines("simulator");
export const machinesPocket = machines("pocket");
