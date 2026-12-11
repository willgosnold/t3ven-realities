// The Thread screen's reader: back through a long thread's conversation, older pages read only as
// the reader nears them, a read that fails and is asked again, the first message, and Latest. Then
// a working thread: back from its ticker and on to it again.
import type { Driver, Journey } from "../lib/journey.ts";

const READ = /history page of speed up the ledger export/;

/** Swipes back until the glasses show `re`, at most `max` times. */
async function backTo(j: Driver, re: RegExp, max = 12) {
  for (let i = 0; i < max && !re.test(j.screen()); i++) await j.press("up");
  await j.see(re);
}

async function readBack(j: Driver) {
  // Opening shows the latest reply and reads no history: the control.
  await j.see(/Ledger export batched\./);
  await j.shot("latest");
  await j.never(READ, 2_500);

  // Back is the message that asked for the reply, its age in the strip. One more is an older reply;
  // the next comes within two entries of the oldest held, and reads one page.
  await j.press("up");
  await j.see(/ (\+ )?\d+h[^\n]*\n[\s\S]*You: Summarize what changed/);
  await j.press("up");
  await j.see(/ (\+ )?\d+h[^\n]*\n[\s\S]*PR 31 opened/);
  await j.never(READ, 1_000);
  await j.shot("older-reply-age");
  await j.press("up");
  await j.see(/You: Open a PR\./);
  await j.server(READ);
  await j.shot("your-message");

  // On through the page that landed. Its next page fails once, and the edge says so.
  await backTo(j, /Could not load earlier messages\.\nSwipe back to try again\./, 16);
  await j.shot("read-failed");
  await j.press("up");
  await j.see(/Loading earlier\.\.\./);
  await j.shot("loading-earlier");
  await j.see(/Staging export finished in 14 s/);
  await j.shot("landed-in-place");
  // A swipe that starts within 120 ms of a page write is taken for the firmware's (settle.ts).
  await j.wait(500);
  await j.press("up");
  await j.see(/From agent: Run the export against staging\./);
  await j.shot("sent-by-agent");
  await backTo(j, /Start of thread/);
  await j.shot("start-of-thread");
  await j.press("up");
  await j.see(/Start of thread/);

  // Latest leads the Actions menu while the reader is away from the newest reply.
  await j.press("click");
  await j.see(/^Latest\nTalk\n/m);
  await j.shot("latest-row");
  await j.choose(/^Latest$/);
  await j.see(/Ledger export batched\./);
}

export const history: Journey = {
  feature: "thread",
  scenario: "history",
  async run(j) {
    await j.see(/api: speed up the ledger/);
    await j.press("click");
    await j.choose(/^Open$/);
    await readBack(j);
    await j.shot("back-at-latest");

    // A working thread: back from the ticker to the message that started the run, and on again.
    await j.press("double_click");
    for (let i = 0; i < 4 && !/1 agent working/.test(j.screen()); i++) await j.press("down");
    await j.press("click");
    await j.choose(/^Working$/);
    await j.choose(/port the importer/);
    await j.see(/web: port the importer +> [\s\S]*Read /);
    await j.shot("ticker");
    await j.wait(500);
    await j.press("up");
    // The ticker shows that message among its lines too; the entry shows it first, alone.
    await j.see(/^[^\n]*\nYou: Now port the CSV parser too\.\n_/);
    await j.shot("behind-the-ticker");
    await j.press("up");
    await j.see(/Queries batched in pages of 500\. The import now takes/);
    await j.wait(500);
    await j.press("down");
    await j.see(/^[^\n]*\nYou: Now port the CSV parser too\.\n_/);
    await j.wait(500);
    await j.press("down");
    await j.see(/web: port the importer +> [\s\S]*Read /);
    await j.shot("ticker-again");
  },
};

/** The same reader on pocket, with a long drag that steps back several entries at once. */
export const historyPocket: Journey = {
  feature: "thread",
  surface: "pocket",
  scenario: "history",
  async run(j) {
    await j.see(/api: speed up the ledger/);
    await j.press("click");
    await j.choose(/^Open$/);
    await j.see(/Ledger export batched\./);
    await j.never(READ, 2_500);
    await j.drag(190);
    await j.see(/You: Commit it\.|Committed as 4f2c1e0|You: Open a PR\./);
    await j.server(READ);
    await j.shot("pocket-drag-back");
    await readBackFrom(j);
  },
};

/** From wherever a drag left the reader: back to the first message and home with Latest. */
async function readBackFrom(j: Driver) {
  await backTo(j, /Could not load earlier messages\./, 20);
  await j.press("up");
  await j.see(/Staging export finished in 14 s/);
  await j.shot("pocket-landed");
  await j.wait(500);
  await backTo(j, /Start of thread/);
  await j.press("click");
  await j.choose(/^Latest$/);
  await j.see(/Ledger export batched\./);
  await j.shot("pocket-latest");
}
