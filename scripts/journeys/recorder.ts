// The ear's recorder: the page the ear serves at /record, where the operator reads sentences for
// the bench. Chromium's fake mic plays a fixture; the recording lands in the corpus with its
// sentence. The ear pocket.ts starts writes to .pocket/ear-data, never the operator's corpus.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Driver, Journey } from "../lib/journey.ts";
import { repoRoot } from "../lib/tag.ts";

const CORPUS = join(repoRoot, ".pocket/ear-data/corpus");
export const pageText = (j: Driver) => j.evaluate("document.body.innerText", "read the page").then((v) => JSON.parse(v) as string);

export async function seeText(j: Driver, re: RegExp, ms = 15_000): Promise<string> {
  const end = Date.now() + ms;
  for (;;) {
    const text = await pageText(j);
    if (re.test(text)) {
      j.note(`= page ${re}`);
      return text;
    }
    if (Date.now() > end) throw new Error(`the recorder never showed ${re}; it shows: ${text.replace(/\s+/g, " ").slice(0, 240)}`);
    await j.wait(300);
  }
}

export const click = (j: Driver, label: string) =>
  j.evaluate(`[...document.querySelectorAll("button")].find((b) => b.textContent === ${JSON.stringify(label)}).click(), "clicked"`, `tap "${label}"`);

export const recorder: Journey = {
  feature: "recorder",
  surface: "pocket",
  scenario: "finished",
  ear: true,
  path: "@ear/record",
  wav: "ear/fixtures/run-tests-commit.wav",
  async run(j) {
    const before = existsSync(CORPUS) ? readdirSync(CORPUS).filter((f) => f.endsWith(".json")).length : 0;
    const first = await seeText(j, /Ear recorder[\s\S]*Sentence \d+ of \d+/);
    await j.phoneShot("recorder");
    const sentence = await j.evaluate(`document.querySelector(".sentence").textContent`, "read the sentence").then((v) => JSON.parse(v) as string);
    if (!sentence) throw new Error(`no sentence to read: ${first}`);
    const { secret } = JSON.parse(readFileSync(join(repoRoot, ".pocket/state.json"), "utf8")).ear as { secret: string };
    await j.evaluate(`(() => { const i = document.querySelector("input"); i.value = ${JSON.stringify(secret)}; return "pasted"; })()`, "paste the ear secret");
    await click(j, "Tap to record");
    await seeText(j, /Recording\.\.\./);
    await j.phoneShot("recording");
    await j.wait(4000);
    await click(j, "Tap when done");
    await seeText(j, /Saved sentence \d+ \(\d+\.\d s\)\./);
    await j.phoneShot("saved");
    const saved = readdirSync(CORPUS).filter((f) => f.endsWith(".json"));
    if (saved.length !== before + 1) throw new Error(`the corpus holds ${saved.length} recordings, expected ${before + 1}`);
    const texts = saved.map((f) => (JSON.parse(readFileSync(join(CORPUS, f), "utf8")) as { text: string }).text);
    if (!texts.includes(sentence)) throw new Error(`no recording of "${sentence}" in ${CORPUS}`);
    j.note(`= corpus: a recording of "${sentence}" beside its WAV`);
  },
};
