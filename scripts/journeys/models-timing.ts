// The Models section's timing line under Voice correction, in a good day and a bad one. The
// journey writes a day of invented counts into its own ear's timing folder with the ear's own
// log (ear/corrections.ts), as the ear and the probe would, then reloads the page so it reads
// .../v1/corrections again. Never the deployed ear's counts.
import { rmSync } from "node:fs";
import { join } from "node:path";
import { timingLog } from "../../ear/corrections.ts";
import { repoRoot } from "../lib/tag.ts";
import type { Journey } from "../lib/journey.ts";

const DIR = join(repoRoot, ".sim", "ear-data", "correction-timing");

/** A day of corrections, one every 20 minutes up to now, `late` of them past the cutoff, `yours` of them the operator's. */
async function aDay(late: number, yours: number) {
  rmSync(DIR, { recursive: true, force: true });
  const clock = { t: 0 };
  const log = timingLog(join(DIR, "probe.json"), { using: () => ({ model: "haiku", effort: "low" }), now: () => clock.t });
  // Five minutes inside the day: times are kept by the minute, so a first sample one minute inside
  // falls out of the window whenever the page reads a few seconds later.
  const start = Date.now() - 24 * 3_600_000 + 5 * 60_000;
  for (let i = 0; i < 72; i++) {
    clock.t = start + i * 20 * 60_000;
    const ms = i < late ? 1600 + (i % 9) * 150 : 950 + (i % 7) * 60;
    await log.watch(i < yours ? "real" : "probe", "a", Promise.resolve().then(() => ((clock.t += ms), "b")));
  }
}

export const modelsTiming: Journey = {
  feature: "models",
  scenario: "digest",
  query: "rest=never",
  digest: "stub",
  ear: true,
  async run(j) {
    await aDay(5, 3);
    await j.see(/Now|agent working|1\/1/);
    await j.reload();
    await j.revealPhone("Voice correction");
    const good = await j.seePhone(/In time 67 of 72 in the last day, 3 of them yours\. Typical 1\.\d s, slow ones 1\.\d s\./);
    if (/Too many come later/.test(good)) throw new Error("a good day showed the advice");
    await j.phoneShot("timing-good");
    await aDay(29, 3);
    await j.reload();
    await j.revealPhone("Voice correction");
    await j.seePhone(/In time 43 of 72 in the last day, 3 of them yours\. Typical 1\.\d s, slow ones 2\.\d s\.\s*Too many come later than 1\.5 s, and a late one leaves your words as heard\. Haiku 5\.5 at low effort is already the fastest pick/);
    await j.phoneShot("timing-bad");
  },
};
