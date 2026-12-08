import { expect, test } from "bun:test";
import type { EarSettings } from "../voice/earSettings.ts";
import { digestRow, fixedRow, speechRow, type ModelsView } from "./models.ts";

const digest = (value: ModelsView["digest"]["state"]): ModelsView["digest"] => ({ url: "https://bob/digest", custom: false, state: value });

test("Card summaries picks the digest's effort beside its model, as the service reports it", () => {
  const html = digestRow(digest({ kind: "ok", value: { model: "sonnet", effort: "medium" }, saving: false, failed: false }), false);
  expect(html).toContain('data-action="digest-model"');
  expect(html).toMatch(/data-action="digest-effort"[^]*<option value="medium" selected>/);
  expect(html).toContain("Sonnet 5.5 at medium effort");
});

test("a digest service older than the setting gets no effort control, never one that does nothing", () => {
  const html = digestRow(digest({ kind: "ok", value: { model: "sonnet" }, saving: false, failed: false }), false);
  expect(html).toContain('data-action="digest-model"');
  expect(html).not.toContain("digest-effort");
});

test("with Off there is no call, so no effort to pick", () => {
  expect(digestRow(digest({ kind: "ok", value: { model: "off", effort: "low" }, saving: false, failed: false }), false)).not.toContain("digest-effort");
});

test("the Models section names the parts that run with no choice as the ear reports them, and nothing it did not report", () => {
  const settings: EarSettings = {
    correction: { model: "haiku", effort: "low" },
    cutoffMs: 1500,
    engine: { running: "parakeet", next: "parakeet", installed: ["parakeet"] },
    fixed: [{ name: "Partials 2", does: "writes your words while you speak" }, { name: "Six Piper voices", does: "speak each new word" }],
  };
  const html = fixedRow({ kind: "ok", value: settings, saving: false, failed: false });
  expect(html).toContain("Partials 2 writes your words while you speak. Six Piper voices speak each new word.");
  expect(html).not.toContain("Moonshine");
  expect(html).not.toContain("<select");
  expect(fixedRow({ kind: "ok", value: { ...settings, fixed: [] }, saving: false, failed: false })).toBe("");
  expect(fixedRow(null)).toBe("");
});

test("Speech to text offers the ear and T3, one line each with its cost on the operator's own recordings, and says T3 serves one take at a time", () => {
  const html = speechRow({ speech: "ear", correctedBy: "ear" });
  expect(html).toMatch(/data-action="speech"[^]*<option value="ear" selected>The ear<[^]*<option value="t3">T3 Code</);
  expect(html).toContain("The ear: 3.4% word errors, first words in about 0.5 s.");
  expect(html).toContain("T3 Code: 5.2% with the ear&#39;s correction, first words in about 2.2 s.");
  expect(html).toContain("one take at a time");
  expect(html).not.toContain("corrected-by");
  expect(html).not.toContain("cutoff");
});

test("with T3's speech the row picks who corrects, and says T3's cleanup misses the cutoff", () => {
  const html = speechRow({ speech: "t3", correctedBy: "t3" });
  expect(html).toMatch(/data-action="speech"[^]*<option value="t3" selected>/);
  expect(html).toMatch(/data-action="corrected-by"[^]*<option value="t3" selected>/);
  expect(html).toContain("T3&#39;s own cleanup takes 2.0 to 2.4 s, so it misses the 1.5 s cutoff today.");
});
