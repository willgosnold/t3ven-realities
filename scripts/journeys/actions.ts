// Actions and Quick reply, and the phrases Quick reply learns from what the glasses send.
import type { Driver, Journey } from "../lib/journey.ts";

/** Opens the failed card for `title`, its Actions, then Quick reply. */
async function quickReply(j: Driver, title: RegExp) {
  for (let i = 0; i < 10 && !/^1\/\d/.test(j.screen()); i++) await j.press("up");
  for (let i = 0; i < 10 && !title.test(j.screen()); i++) await j.press("down");
  await j.see(title);
  await j.press("click");
  await j.choose(/^Open$/);
  await j.see(/failed/);
  await j.press("click");
  await j.see(/^Talk\nQuick reply\nSettle/m);
  await j.choose(/^Quick reply$/);
  await j.see(/Continue/);
}

export const actions: Journey = {
  feature: "actions",
  scenario: "phrases",
  async run(j) {
    await j.see(/failed/);
    await quickReply(j, /bump node in ci/);
    await j.see(/^Continue\nRun the tests\nCommit it\nExplain briefly\nStop and summarize/m);
    await j.shot("quick-reply-defaults");
    await j.choose(/^Commit it$/);
    await j.server(/message\.dispatch on bump node in ci/);
    await j.saw(/Sent/);
    await j.press("double_click");
    await quickReply(j, /fix flaky upload test/);
    await j.choose(/^Commit it$/);
    await j.server(/message\.dispatch on fix flaky upload test/);
    await j.press("double_click");
    await quickReply(j, /rotate the deploy key/);
    await j.see(/^Commit it\nContinue\nRun the tests/m);
    await j.shot("quick-reply-learned");
    await j.seePhone(/Commit it\s*Sent 2 times/);
    await j.phoneShot("phone-phrases");
  },
};
