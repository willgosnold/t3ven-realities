// The rows that send words, now that no agent writes NEXT lines: a finished card's menu leads with
// T3 Code's suggestion and sends it as said; a failed card and one that asks in prose, where T3
// is silent, still answer, open and talk. Quick reply leads with the suggestion too.
import type { Journey } from "../lib/journey.ts";

export const next: Journey = {
  feature: "card",
  scenario: "next",
  async run(j) {
    await j.see(/^1\/3 +failed[\s\S]*x infra: bump node to 24 in ci[\s\S]*Install failed on node 24/);
    await j.press("click");
    await j.see(/^ *(> )?Open\n *(> )?Talk\n *(> )?Snooze\n *(> )?Settle/m);
    await j.shot("failed-menu");
    await j.press("double_click");
    await j.press("down");
    await j.see(/^2\/3 +done[\s\S]*web: tidy the billing migrations[\s\S]*Squash them into one, or keep them separate\?/);
    await j.press("click");
    await j.see(/^ *(> )?Open\n *(> )?Talk/m);
    await j.press("double_click");
    await j.press("down");
    await j.see(/^3\/3 +done[\s\S]*api: add rate limit to the public api/);
    await j.press("click");
    // As text the suggestion sits above Open; as a list Open comes first.
    await j.see(/Send "commit this"\n *(> )?Open\n *(> )?Talk|^Open\nSend "commit this"\nTalk/m);
    await j.shot("done-menu");
    await j.choose(/^Open$/);
    await j.see(/Rate limit added/);
    await j.press("click");
    await j.choose(/^Quick reply$/);
    await j.see(/"commit this"\n *(> )?Continue\n *(> )?Run the tests/);
    await j.shot("done-quick-reply");
    await j.choose(/^"commit this"$/);
    // As said: nothing added to the words.
    await j.server(/message\.dispatch on add rate limit to the public api: "commit this"$/);
    await j.saw(/Sent|Started|Steered/);
  },
};
