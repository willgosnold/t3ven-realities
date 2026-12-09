// The recorder's "Your words" round on the invented lexicon (ear/fixtures/demo-lexicon.json) and
// the operator's invented sentences beside it (demo-lexicon-sentences.json). The round's first
// sentence is a template carrying the lexicon's top two words, which have no sentence of the
// operator's; the next are the operator's own, one of them carrying two words; a dependency
// alone is in no sentence. Chromium's fake mic plays a voice reading the first, which the
// recogniser alone writes "Ask Siobhan to review it, then look at Tailnut again" through
// Chromium's mic ("Tail Net" from the file itself). The lexicon learns that Siobhan is heard right
// and how tailnet comes out, the round's end says so in counts, and the Words page on the phone
// page shows the evidence for each word and counts the words the operator uses and the names.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Journey } from "../lib/journey.ts";
import { repoRoot } from "../lib/tag.ts";
import { click, pageText, seeText } from "./recorder.ts";

const FIRST = "Ask Siobhan to review it, then look at tailnet again.";
/** The operator's own invented sentences, in round order (ear/fixtures/demo-lexicon-sentences.json). */
const OWN = ["Can you move the auth tables over to Supabase before Friday?", "Ask Xiomara whether the Ollama box can take the night shift.", "Run kubectl against staging first and tell me what breaks."];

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
    const exact = (s: string) => s.replace(/[.,?]/g, "\\$&");
    await seeText(j, new RegExp(`Sentence 1 of 6\\. Your own words\\.[\\s\\S]*${exact(FIRST)}`));
    await j.phoneShot("your-words");

    await click(j, "Tap to record");
    await seeText(j, /Recording\.\.\./);
    await j.wait(4500);
    await click(j, "Tap when done");
    await seeText(j, /Saved sentence 1 \(\d+\.\d s\)\./);
    await seeText(j, new RegExp(`Sentence 2 of 6\\. Your own words\\.[\\s\\S]*${exact(OWN[0]!)}`));
    await j.phoneShot("own-sentence");
    for (const [i, own] of OWN.slice(1).entries()) {
      await click(j, "Skip");
      await seeText(j, new RegExp(`Sentence ${i + 3} of 6\\.[\\s\\S]*${exact(own)}`));
    }
    if (/Kysely/.test(await pageText(j))) throw new Error("a word only a dependency names is in the round");
    for (let i = 0; i < 3; i++) await click(j, "Skip");
    await seeText(j, /Round done: 6 sentences of your words\.[\s\S]*1 word confirmed fine in your voice\.[\s\S]*1 real mishearing learned\.[\s\S]*7 words are still only guessed from synthetic voices\./);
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
      if (learned.test(text) && /8 words you use, 1 name of your projects and people\.[\s\S]*7 words are still only guessed[\s\S]*Record your words/.test(text) && /Turborepo\s+Your project/.test(text) && !/Kysely/.test(text)) break;
      if (Date.now() > end) throw new Error(`the Words page never showed what the voice taught; it shows: ${text.replace(/\s+/g, " ").slice(0, 600)}`);
      await j.wait(300);
    }
    j.note(`= Words page: 8 words you use, 1 name; Siobhan heard right in your voice 1 of 1; tailnet heard as “${as}” in your voice 1 of 1; Turborepo your project; Kysely absent; 7 words still only guessed, Record your words`);
    await j.evaluate(`document.querySelector(".words-page").scrollIntoView(), "scrolled"`, "scroll to the Words page");
    await j.phoneShot("words-learned");
  },
};

/** The empty round: every word the operator uses is heard right in their voice, so the recorder says so and offers none. */
export const wordsRoundDone: Journey = {
  feature: "words",
  surface: "pocket",
  scenario: "finished",
  ear: true,
  lexicon: "ear/fixtures/demo-lexicon-done.json",
  path: "@ear/record?round=words",
  async run(j) {
    const state = JSON.parse(readFileSync(join(repoRoot, ".pocket/state.json"), "utf8")) as { ear: { secret: string } };
    await j.evaluate(`localStorage.setItem("t3ven-ear-recorder-pass", ${JSON.stringify(state.ear.secret)}), setTimeout(() => location.reload(), 50), "kept"`, "keep the ear secret");
    await j.wait(1500);
    await seeText(j, /Nothing left to record: your voice has got every one of your words right\./);
    if (/Tap to record/.test(await pageText(j)) && JSON.parse(await j.evaluate(`String(document.querySelector(".big")?.hidden)`, "is the record button hidden")) !== "true")
      throw new Error("an empty round still offers a recording");
    await j.phoneShot("round-empty");
  },
};
