// Reset T-3PO: the phone page's Reset, tapped twice, starts a fresh T-3PO on the model the old one
// had and archives the old one. The model row still reads that model, now from the new thread.
import type { Journey } from "../lib/journey.ts";

export const t3poReset: Journey = {
  feature: "t3po",
  scenario: "working",
  async run(j) {
    await j.see(/All clear[\s\S]*1 agent working/);
    await j.tapPhone("Change");
    await j.seePhone(/Start T-3PO on it/);
    await j.fillPhone("Model", "claudeAgent/claude-sonnet-5-5");
    await j.fillPhone("Reasoning", "low");
    await j.tapPhone("Start T-3PO on it");
    await j.server(/launch T-3PO in proj-scratch on .*"claude-sonnet-5-5".*"low"/, 15_000);
    await j.seePhone(/T-3PO model\s*Claude Sonnet 5\.5, Low/);
    await j.revealPhone("Reset T-3PO");
    await j.phoneShot("before-reset");
    await j.tapPhone("Reset");
    await j.seePhone(/Reset T-3PO[\s\S]*Tap again/);
    await j.never(/launch T-3PO|thread\.archive/, 1_000);
    await j.tapPhone("Tap again");
    await j.server(/launch T-3PO in proj-scratch on .*"claude-sonnet-5-5".*"low"/, 15_000);
    await j.server(/thread\.archive on T-3PO/);
    await j.seePhone(/Reset T-3PO[\s\S]*Done/);
    await j.phoneShot("reset-done");
    await j.seePhone(/T-3PO model\s*Claude Sonnet 5\.5, Low/);
  },
};
