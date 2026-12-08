// The recorder's "Your words" round on the invented lexicon (ear/fixtures/demo-lexicon.json). The
// round's first sentence is the lexicon's top two words; Chromium's fake mic plays a voice reading
// it, which the recogniser alone writes "Ask Siobhan to review it, then look at Tailnut again"
// through Chromium's mic ("Tail Net" from the file itself).
// The lexicon learns that Siobhan is heard right and how tailnet comes out, the round's end says
// so in counts, and the Words page on the phone page shows where each fact came from.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Journey } from "../lib/journey.ts";
import { repoRoot } from "../lib/tag.ts";
import { click, seeText } from "./recorder.ts";

const FIRST = "Ask Siobhan to review it, then look at tailnet again.";

export const wordsRound: Journey = {
  feature: "words",
  surface: "pocket",
  scenario: "finished",
  ear: true,
  lexicon: "ear/fixtures/demo-lexicon.json",
  path: "@ear/record?round=words",
  wav: "ear/fixtures/siobhan-tailnet.wav",
  async run(j) {
    const state = JSON.parse(readFileSync(join(repoRoot, ".pocket/state.json"), "utf8")) as { ear: { origin: string; secret: string }; vite: string };
    // Off the tailnet the page needs the ear's secret, which the operator pastes once and the page keeps.
    await j.evaluate(`localStorage.setItem("t3ven-ear-recorder-pass", ${JSON.stringify(state.ear.secret)}), setTimeout(() => location.reload(), 50), "kept"`, "keep the ear secret");
    await j.wait(1500);
    await seeText(j, new RegExp(`Sentence 1 of 5\\. Your own words\\.[\\s\\S]*${FIRST.replace(/[.,]/g, "\\$&")}`));
    await j.phoneShot("your-words");

    await click(j, "Tap to record");
    await seeText(j, /Recording\.\.\./);
    await j.wait(4500);
    await click(j, "Tap when done");
    await seeText(j, /Saved sentence 1 \(\d+\.\d s\)\./);
    for (let i = 0; i < 4; i++) await click(j, "Skip");
    await seeText(j, /Round done: 5 sentences of your words\.[\s\S]*1 word confirmed fine in your voice\.[\s\S]*1 real mishearing learned\.[\s\S]*8 words are still only guessed from synthetic voices\./);
    await j.phoneShot("round-summary");

    const shown = (await (await fetch(`${state.ear.origin}/lexicon`, { headers: { authorization: `Bearer ${state.ear.secret}` } })).json()) as { entries: { term: string; voice: { right: number; of: number; heard: string[] } | null }[] };
    const voice = Object.fromEntries(shown.entries.map((e) => [e.term, e.voice]));
    if (voice.Siobhan?.right !== 1 || voice.Siobhan.of !== 1) throw new Error(`the ear did not learn that Siobhan is heard right: ${JSON.stringify(voice.Siobhan)}`);
    if (voice.tailnet?.right !== 0 || !voice.tailnet.heard.length) throw new Error(`the ear did not learn how tailnet is misheard: ${JSON.stringify(voice.tailnet)}`);
    const as = voice.tailnet.heard[0]!;
    j.note(`= ear: Siobhan heard right 1 of 1; tailnet heard as "${as}" 1 of 1`);
    const learned = new RegExp(`Siobhan[\\s\\S]*Heard right in your voice 1 of 1[\\s\\S]*tailnet[\\s\\S]*Heard as \u201c${as.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\u201d in your voice 1 of 1`);

    // The Words page, on the phone page beside the app.
    await j.evaluate(`setTimeout(() => (location.href = ${JSON.stringify(`${state.vite}/pocket.html`)}), 50), "going"`, "open the phone page");
    await j.wait(3000);
    // Pocket keeps the phone page behind Settings.
    const open = `(() => { const s = [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Settings"); const b = document.querySelector("[data-action='words-open']"); if (!s || !b) return "missing"; s.click(); b.click(); return "opened"; })()`;
    for (let i = 0; i < 40 && JSON.parse(await j.evaluate(open, `tap "See words"`)) !== "opened"; i++) await j.wait(500);
    const words = `document.querySelector(".words-page")?.innerText ?? ""`;
    for (let end = Date.now() + 15_000; ; ) {
      const text = JSON.parse(await j.evaluate(words, "read the Words page")) as string;
      if (learned.test(text) && /8 words are still only guessed[\s\S]*Record your words/.test(text)) break;
      if (Date.now() > end) throw new Error(`the Words page never showed what the voice taught; it shows: ${text.replace(/\s+/g, " ").slice(0, 600)}`);
      await j.wait(300);
    }
    j.note(`= Words page: Siobhan heard right in your voice 1 of 1; tailnet heard as “${as}” in your voice 1 of 1; 8 words still only guessed, Record your words`);
    await j.evaluate(`document.querySelector(".words-page").scrollIntoView(), "scrolled"`, "scroll to the Words page");
    await j.phoneShot("words-learned");
  },
};
