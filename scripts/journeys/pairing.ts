// Pairing and the phone page: an unpaired app pairs with a code, then the deck arrives.
import type { Journey } from "../lib/journey.ts";

export const pairing: Journey = {
  feature: "pairing",
  scenario: "finished",
  query: "dev=0",
  async run(j) {
    await j.see(/Open T3ven on your phone/);
    await j.shot("glasses-unpaired");
    await j.seePhone(/Pair with your T3 server/);
    await j.phoneShot("phone-form");
    await j.fillPhone("Server address", j.fakeOrigin());
    await j.fillPhone("Pairing code", "WRONG-CODE");
    await j.tapPhone("Pair");
    await j.server(/pair refused/);
    await j.seePhone(/That code didn't work/);
    await j.phoneShot("phone-refused");
    await j.tapPhone("Try again");
    await j.seePhone(/Pair with your T3 server/);
    await j.fillPhone("Server address", j.fakeOrigin());
    await j.fillPhone("Pairing code", "FAKE-PAIR");
    await j.tapPhone("Pair");
    await j.server(/pair accepted/);
    await j.seePhone(/fake T3[\s\S]*\d+\s*threads? needs? you/);
    await j.phoneShot("phone-paired");
    await j.see(/^1\/2 +done[\s\S]*api: fix the oauth/);
    await j.shot("glasses-paired-deck");
  },
};
