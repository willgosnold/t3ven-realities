// Actions and Quick reply, and the phrases Quick reply learns: only words the operator typed or
// said. A tap on a Quick reply row sends its words and teaches nothing. Pocket, since it types.
import type { Driver, Journey } from "../lib/journey.ts";

/** Opens the failed card for `title` on Now, then its thread. */
async function openThread(j: Driver, title: RegExp) {
  for (let i = 0; i < 10 && !/^1\/\d/.test(j.screen()); i++) await j.press("up");
  for (let i = 0; i < 10 && !title.test(j.screen()); i++) await j.press("down");
  await j.see(title);
  await j.press("click");
  await j.choose(/^Open$/);
  await j.see(/failed/);
}

/** From a thread: its Actions, then Quick reply. */
async function quickReply(j: Driver) {
  await j.press("click");
  await j.see(/^Talk\nQuick reply\nSettle/m);
  await j.choose(/^Quick reply$/);
  await j.see(/Continue/);
}

/** From a thread: the operator types `words`, then taps Send on the confirm page. */
async function typeTo(j: Driver, thread: string, words: string) {
  await j.type(words);
  await j.see(/Tap sends\. Double tap cancels\./);
  await j.press("click");
  await j.server(new RegExp(`message\\.dispatch on ${thread}: "${words}"`));
}

export const actions: Journey = {
  feature: "actions",
  surface: "pocket",
  scenario: "phrases",
  async run(j) {
    await j.see(/failed/);
    await openThread(j, /bump node in ci/);
    await quickReply(j);
    await j.see(/^Continue\nRun the tests\nCommit it\nExplain briefly\nStop and summarize/m);
    await j.shot("quick-reply-defaults");
    await j.choose(/^Commit it$/);
    await j.server(/message\.dispatch on bump node in ci: "Commit it"/);
    await j.saw(/Sent/);
    await typeTo(j, "bump node in ci", "commit it");
    await j.press("double_click");
    await openThread(j, /fix flaky upload test/);
    await typeTo(j, "fix flaky upload test", "commit it");
    await j.press("double_click");
    await openThread(j, /rotate the deploy key/);
    await quickReply(j);
    await j.see(/^commit it\nContinue\nRun the tests/im);
    await j.shot("quick-reply-learned");
    await j.tapPhone("Settings");
    // Typed to two threads: 2. The tap on `Commit it` would have made it 3.
    await j.seePhone(/commit it\s*Sent 2 times/i);
    await j.revealPhone("Quick reply");
    await j.phoneShot("phone-phrases");
  },
};
