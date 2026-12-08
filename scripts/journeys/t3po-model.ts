// T-3PO's model: the phone page lists the server's models, starts T-3PO on one, then moves it to
// another provider. The row shows what T3 reports for the thread, not what was picked.
import type { Journey } from "../lib/journey.ts";

export const t3poModel: Journey = {
  feature: "t3po",
  scenario: "working",
  async run(j) {
    await j.see(/All clear[\s\S]*1 agent working/);
    await j.seePhone(/T-3PO model\s*No T-3PO yet\. It starts on Claude Opus 5\.5, Medium\./);
    await j.phoneShot("no-t3po-yet");
    await j.tapPhone("Change");
    await j.seePhone(/Model\s*[\s\S]*Reasoning/);
    const page = await j.seePhone(/Start T-3PO on it/);
    if (/Opus 4\.8|Cursor/.test(page)) throw new Error("the picker lists a legacy model or a disabled provider");
    await j.fillPhone("Model", "claudeAgent/claude-sonnet-5-5");
    await j.fillPhone("Reasoning", "low");
    await j.phoneShot("sonnet-low-picked");
    await j.tapPhone("Start T-3PO on it");
    await j.server(/launch T-3PO in proj-scratch on .*"claude-sonnet-5-5".*"low"/, 15_000);
    await j.seePhone(/T-3PO model\s*Claude Sonnet 5\.5, Low/);
    await j.tapPhone("Change");
    await j.fillPhone("Model", "codex/gpt-6.1-terra");
    await j.fillPhone("Reasoning", "high");
    await j.tapPhone("Use this model");
    await j.server(/provider\.switch on T-3PO: .*"gpt-6\.1-terra".*"high"/);
    await j.seePhone(/T-3PO model\s*GPT-6\.1 Terra, High/);
    await j.phoneShot("terra-from-t3");
    await j.tapPhone("Change");
    await j.fillPhone("Reasoning", "low");
    await j.tapPhone("Use this model");
    await j.server(/thread\.model-selection\.set on T-3PO: .*"gpt-6\.1-terra".*"low"/);
    await j.seePhone(/T-3PO model\s*GPT-6\.1 Terra, Low/);
  },
};
