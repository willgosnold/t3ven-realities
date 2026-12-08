// The real engine, where its models are already cached (bob, a dev machine). Elsewhere, such as
// CI, it is skipped rather than downloading 570 MB.
import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { wavPcm16 } from "../src/voice/wav.ts";
import { MODELS, cacheDir } from "./models.ts";

const cached = Object.values(MODELS).every((m) => existsSync(join(cacheDir(), m)));

const samples = (file: string, seconds: number) => {
  const pcm = wavPcm16(new Uint8Array(readFileSync(join(import.meta.dir, "fixtures", file))));
  const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const out = new Float32Array(Math.min(pcm.byteLength / 2, seconds * 16000));
  for (let i = 0; i < out.length; i++) out[i] = view.getInt16(i * 2, true) / 32768;
  return out;
};

/** A phrase of one to five words said three times or more in a row. */
const loops = (text: string) => /\b(\w+(?:\W+\w+){0,4})\b(?:\W+\1\b){2,}/i.test(text);

test.skipIf(!cached)("a partial cut mid-word never shows the decoder looping on it", async () => {
  const { sherpaEngine } = await import("./engine.ts");
  const engine = await sherpaEngine({ threads: 2, silenceMs: 2000 });
  // 5.25 s into this clip the buffer ends inside "a worktree", and Moonshine wrote
  // "fix the Oauth redirect an oauth redirect an oauth redirect ..." for 78 tokens.
  const cut = await engine.partial(samples("new-thread-oauth.wav", 5.25), []);
  expect(loops(cut)).toBe(false);
  // Healthy partials around it still come through.
  expect(await engine.partial(samples("new-thread-oauth.wav", 5.3), [])).toMatch(/^Start .* redirect/);
}, 60_000);

test("a decode runs away when it writes more than about 6.5 tokens a second of audio", async () => {
  const { ranAway } = await import("./engine.ts");
  const second = 16000;
  expect(ranAway(78, 5.25 * second)).toBe(true);
  expect(ranAway(19, 6.25 * second)).toBe(false);
  expect(ranAway(19, 5.15 * second)).toBe(false);
  expect(ranAway(8, 1.2 * second)).toBe(false);
});
