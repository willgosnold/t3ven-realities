import { expect, test } from "bun:test";
import { EMPTY_TALLY, type CorrectionStats, type Tally } from "../voice/corrections.ts";
import type { Correction, EarSettings } from "../voice/earSettings.ts";
import { correctionTiming, digestRow, earRows, fixedRow, speechRow, type ModelsView } from "./models.ts";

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

const tally = (asked: number, inTime: number, p50Ms: number | null = 1300, p90Ms: number | null = 2400): Tally => ({ asked, inTime, unchanged: 0, late: asked - inTime, failed: 0, p50Ms, p90Ms });
const stats = (all: Tally, probe: Tally = EMPTY_TALLY): CorrectionStats => {
  const by = { real: EMPTY_TALLY, practice: EMPTY_TALLY, probe, all };
  return { limitMs: 1500, windows: { hour: by, day: by, week: by }, byHour: Array.from({ length: 24 }, () => by) };
};
const haikuLow = { model: "haiku", effort: "low" } as const;

test("Voice correction says in one line how often the fix arrived in time over the last day, and no more when that is 8 in 10 or better", () => {
  const html = correctionTiming(stats(tally(10, 8), tally(7, 6)), haikuLow);
  expect(html).toContain("In time 8 of 10 in the last day, 3 of them yours. Typical 1.3 s, slow ones 2.4 s.");
  expect(html).not.toContain("correction-late");
  expect(correctionTiming(stats(tally(10, 9), tally(10, 9)), haikuLow)).toContain("In time 9 of 10 in the last day, all hourly checks.");
  expect(correctionTiming(stats(tally(2, 2)), haikuLow)).toContain("In time 2 of 2 in the last day. Typical");
});

test("when fewer than 8 in 10 arrive in time, a second line says what the operator can change", () => {
  const bad = stats(tally(10, 7), tally(10, 7));
  const line = (c: Correction) => /data-slot="correction-late">([^<]*)</.exec(correctionTiming(bad, c))?.[1];
  expect(line(haikuLow)).toBe("Too many come later than 1.5 s, and a late one leaves your words as heard. Haiku 5.5 at low effort is already the fastest pick, so the delay is not a setting here. Off stops asking.");
  expect(line({ model: "haiku", effort: "medium" })).toContain("set Correction effort to Low.");
  expect(line({ model: "sonnet", effort: "low" })).toContain("pick it as the Correction model.");
});

test("the timing line waits for counts: nothing before any, and no advice on fewer than five", () => {
  expect(correctionTiming(null, haikuLow)).toBe("");
  expect(correctionTiming(stats(EMPTY_TALLY), haikuLow)).toBe("");
  expect(correctionTiming(stats(tally(3, 1)), haikuLow)).not.toContain("correction-late");
  expect(correctionTiming(stats(tally(4, 0, null, null)), haikuLow)).toContain("In time 0 of 4 in the last day.</p>");
});

test("the correction row carries the timing line, and Off carries none", () => {
  const settings: EarSettings = { correction: haikuLow, cutoffMs: 1500, engine: { running: "parakeet", next: "parakeet", installed: ["parakeet"] }, fixed: [] };
  const counts = stats(tally(10, 9));
  expect(earRows({ kind: "ok", value: settings, saving: false, failed: false }, counts)).toContain("In time 9 of 10");
  expect(earRows({ kind: "ok", value: { ...settings, correction: { model: "off", effort: "low" } }, saving: false, failed: false }, counts)).not.toContain("In time");
});
