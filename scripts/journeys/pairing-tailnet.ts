// Zero pairing over the tailnet: pocket on a fresh browser profile, no stored session and nothing
// typed, goes from the URL to the deck. The fake T3 stands in for Tailscale Serve (--tailnet), so
// its session route sees the operator's login, as bob's pocket service does. A reload reuses the
// session the browser keeps: the server issues no second one.
import type { Journey } from "../lib/journey.ts";

export const pairingTailnet: Journey = {
  feature: "pairing",
  surface: "pocket",
  scenario: "finished",
  query: "dev=0",
  tailnet: "you@example.com",
  async run(j) {
    await j.server(/session: issued t3ven-pocket-fake-phone \(fake-tailnet-1\) to you@example\.com/);
    await j.see(/^1\/2 +done[\s\S]*api: fix the oauth/);
    await j.shot("deck-nothing-typed");
    await j.phoneShot("pocket-nothing-typed");
    await j.tapPhone("Settings");
    await j.seePhone(/fake T3[\s\S]*Connected over your tailnet as you@example\.com/);
    await j.seePhone(/Ear[\s\S]*\/ear · Connected over your tailnet/);
    await j.phoneShot("phone-tailnet");
    await j.tapPhone("Back to the HUD");
    await j.reload();
    await j.see(/^1\/2 +done[\s\S]*api: fix the oauth/);
    await j.never(/session: issued/, 3000);
  },
};

/** The glasses app in the simulator, the same way: its phone page needs no code. */
export const pairingTailnetGlasses: Journey = {
  feature: "pairing",
  scenario: "finished",
  query: "dev=0",
  tailnet: "you@example.com",
  async run(j) {
    await j.server(/session: issued t3ven-glasses-fake-phone \(fake-tailnet-1\) to you@example\.com/);
    await j.see(/^1\/2 +done[\s\S]*api: fix the oauth/);
    await j.shot("glasses-deck-nothing-typed");
    await j.seePhone(/fake T3[\s\S]*Connected over your tailnet as you@example\.com/);
    await j.phoneShot("glasses-phone-tailnet");
  },
};
