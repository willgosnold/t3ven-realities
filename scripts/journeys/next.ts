// The replies an agent offers under NEXT: the first rows of a failed card's menu, a card that
// asks in prose and a finished one, ahead of T3 Code's suggestion, and of Quick reply. One is sent.
// A cold start on the menu and on Quick reply brings the rows back.
import type { Journey } from "../lib/journey.ts";

export const next: Journey = {
  feature: "card",
  scenario: "next",
  async run(j) {
    await j.see(/^1\/3 +failed[\s\S]*x infra: bump node to 24 in ci[\s\S]*Install failed on node 24/);
    await j.shot("failed-card");
    await j.press("click");
    await j.see(/^Send "Retry after bumping sharp and canvas"\nSend "Skip the node bump"\nOpen\nTalk\nSnooze\nSettle/m);
    await j.shot("failed-menu");
    await j.press("double_click");
    await j.press("down");
    await j.see(/^2\/3 +done[\s\S]*web: tidy the billing migrations[\s\S]*Squash or keep separate\?/);
    await j.shot("asked-card");
    await j.press("click");
    await j.see(/^Send "Squash them into one"\nSend "Keep them separate"\nOpen/m);
    await j.shot("asked-menu");
    await j.choose(/^Send "Keep them separate"$/);
    await j.server(/message\.dispatch on tidy the billing migrations: "Keep them separate\\n\\n\(Sent from smart glasses/);
    await j.saw(/Sent/);
    await j.see(/^\d\/\d +done[\s\S]*api: add rate limit to the public api/);
    await j.press("click");
    await j.see(/^Send "Commit and push it"\nSend "Add a test for the burst case"\nSend "commit this"\nOpen/m);
    await j.shot("done-menu");
    // A wake can be a cold start. The menu comes back with the agent's replies, though Now's
    // first card is another thread's.
    await j.reload();
    await j.see(/^Send "Commit and push it"\nSend "Add a test for the burst case"\nSend "commit this"\nOpen/m, 30_000);
    await j.shot("done-menu-after-cold-start");
    await j.choose(/^Open$/);
    await j.see(/Rate limit added/);
    await j.press("click");
    await j.choose(/^Quick reply$/);
    await j.see(/^"Commit and push it"\n"Add a test for the burst case"\n"commit this"\nContinue\nRun the tests$/m);
    await j.shot("done-quick-reply");
    await j.reload();
    await j.see(/^"Commit and push it"\n"Add a test for the burst case"\n"commit this"\nContinue\nRun the tests$/m, 30_000);
    await j.shot("quick-reply-after-cold-start");
  },
};
