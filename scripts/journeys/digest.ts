// The digest: a card shows its reply's first lines the moment its thread stops, and swaps to the
// digest service's lines when they come (the stub model takes 3 s). With the service unreachable,
// the card keeps its first lines and every row still works.
import type { Journey } from "../lib/journey.ts";

const FIRST = /1\/1 +done[\s\S]*api: add rate limit to the public api[\s\S]*Rate limit added to the public API\. Each token gets 100/;
const DIGEST = /1\/1 +done[\s\S]*Rate limit added to the public API\nEach token gets 100 requests a minute\nFour new tests pass/;

export const digest: Journey = {
  feature: "digest",
  scenario: "digest",
  speed: 4,
  query: "rest=never",
  digest: "stub",
  async run(j) {
    await j.see(/1 agent working/);
    await j.see(FIRST, 60_000);
    await j.wait(800); // the simulator draws a text upgrade a moment after it lands
    await j.shot("first-lines");
    await j.see(DIGEST, 15_000);
    await j.wait(800);
    await j.shot("digest");
    await j.press("click");
    await j.see(/Send "commit this"/);
    await j.choose(/^Open$/);
    const text = await j.see(/Rate limit added to the public API\nEach token gets 100 requests a minute[\s\S]*The bucket lives/);
    if (text.indexOf("Four new tests pass") > text.indexOf("The bucket lives")) throw new Error("the digest does not lead the reply");
    await j.shot("thread-leads-with-digest");
  },
};

export const digestDown: Journey = {
  feature: "digest",
  scenario: "digest",
  speed: 4,
  query: "rest=never",
  digest: "down",
  async run(j) {
    await j.see(FIRST, 60_000);
    await j.wait(8000);
    const text = await j.see(FIRST);
    if (DIGEST.test(text)) throw new Error("a digest came from a service that is down");
    await j.shot("unreachable-first-lines");
    await j.press("click");
    // As text the suggestion sits above Open; as a list Open comes first.
    await j.see(/Send "commit this"\n *(> )?Open|^Open\nSend "commit this"$/m);
    await j.shot("unreachable-menu");
  },
};
