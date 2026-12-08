// The Models section: the phone page changes the ear's correction model and the digest's model,
// and each row then shows what its service answered. Runs an ear and a stub digest of its own, on
// their own ports and settings files, never the deployed ones.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { repoRoot } from "../lib/tag.ts";
import type { Journey } from "../lib/journey.ts";

const kept = (file: string) => readFileSync(join(repoRoot, ".sim", file), "utf8");

export const models: Journey = {
  feature: "models",
  scenario: "digest",
  query: "rest=never",
  digest: "stub",
  ear: true,
  async run(j) {
    await j.see(/Now|agent working|1\/1/);
    await j.revealPhone("Models");
    await j.seePhone(/Card summaries\s*Sonnet 5\.5 writes each finished card/);
    await j.seePhone(/Voice correction\s*Haiku 5\.5 fixes names/);
    await j.seePhone(/Voice engine\s*Writes the final text/);
    await j.phoneShot("models-default");
    await j.fillPhone("Correction model", "sonnet");
    await j.seePhone(/Voice correction\s*Sonnet 5\.5 fixes names/);
    if (!/"model":"sonnet"/.test(kept("ear-settings.json"))) throw new Error("the ear did not keep the correction model");
    await j.fillPhone("Card summaries", "off");
    await j.seePhone(/Card summaries\s*Off: cards show the reply's first lines/);
    if (!/"model":"off"/.test(kept("digest.json"))) throw new Error("the digest service did not keep Off");
    await j.revealPhone("Models");
    await j.phoneShot("models-changed");
  },
};
