// Move: a card's menu offers every other machine in the deck. On the laptop's card, Move to bob
// is refused, and the strip says why: bob has no project of that repository. On bob's card, Move
// to the laptop moves it with its conversation and work, as T3 Code's own Move does: its card
// leaves bob, and returns from the laptop once the thread there picks it up, with the laptop's
// reply. The laptop's clock runs ten minutes behind bob's, so the conversation T3 imports with
// bob's times looks newer than the laptop's own reply: the card must show the reply anyway.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Driver, Journey } from "../lib/journey.ts";

const LOGIN = "you@example.com";
const BOB_CARD = /fake T3\n[\s\S]*api: fix the oauth redirect loop/;
const LAPTOP_CARD = /elitebook\n[\s\S]*rig: bench the new kernel/;

/** Swipes back to the first card, then along the deck until `re` is on the glasses. */
async function swipeTo(j: Driver, re: RegExp) {
  for (let i = 0; i < 4 && !(await j.see(/^1\//, 500).then(() => true, () => false)); i++) await j.press("up");
  for (let i = 0; i < 4; i++) {
    if (await j.see(re, 1500).then(() => true, () => false)) return;
    await j.press("down");
  }
  await j.see(re);
}

export const machinesMoveRow: Journey = {
  feature: "machines",
  scenario: "finished",
  query: "dev=0&rest=never",
  tailnet: LOGIN,
  async run(j) {
    const port = String(20_000 + Math.floor(Math.random() * 20_000));
    // The laptop links back to bob, so a move from the laptop has somewhere to go.
    const laptopLinks = join(mkdtempSync(join(tmpdir(), "laptop-links-")), "links.json");
    writeFileSync(laptopLinks, JSON.stringify([{ id: "env-home", label: "fake T3", urls: [j.fakeOrigin()] }]));
    j.background("laptop", ["scripts/fake-t3.ts", "laptop", "--machine", "elitebook", "--port", port, "--links", laptopLinks, "--skew", "-600"], {});
    await j.logged("laptop", /fake T3 \(laptop\) on/);
    writeFileSync(j.linksFile(), JSON.stringify([{ id: "env-elitebook", label: "elitebook", urls: [`http://127.0.0.1:${port}`] }]));
    await j.reload();
    await j.logged("laptop", /pair accepted/);
    await j.see(/^\d\/3 +done/, 20_000);

    await swipeTo(j, LAPTOP_CARD);
    await j.press("click");
    await j.see(/Move to fake T3/);
    if (/^Move/.test(j.cursorRow() ?? "")) throw new Error("the menu opened on a Move row");
    await j.shot("move-row-on-laptop-card");
    await j.choose(/^Move to fake T3$/);
    await j.saw(/Moving/);
    // T3's options say no project on bob has this repository, so nothing starts.
    await j.see(/No project on fake T3/, 10_000);
    await j.shot("refused-no-project-on-bob");
    await j.never(/import bench the new kernel/, 1000);
    await j.see(LAPTOP_CARD);

    await swipeTo(j, BOB_CARD);
    await j.press("click");
    await j.choose(/^Move to elitebook$/);
    await j.saw(/Moving/);
    await j.server(/move fix the oauth redirect loop[^\n]*: departed as thread:import:/, 10_000);
    await j.logged("laptop", /import fix the oauth redirect loop[^\n]* as thread:import:[^\n]* from fake T3 into elitebook-proj-api/);
    await j.saw(/Moved to elitebook/, 10_000);
    // Its card comes back once the thread on the laptop has picked it up.
    await j.see(/^\d\/3 /, 30_000);
    await swipeTo(j, /elitebook\n[\s\S]*api: fix the oauth redirect loop[\s\S]*picked up on elitebook/);
    await j.shot("moved-card-on-elitebook");
    for (let i = 0; i < 4; i++, await j.press("down")) if (BOB_CARD.test(j.screen())) throw new Error("bob still shows the card it moved away");
  },
};
