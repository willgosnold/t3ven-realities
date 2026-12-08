// The first-day check, as data: its steps in order, what each finds, the numbers it judges
// timings by, and the table the operator pastes into an issue. The screen is ./screens/check.ts.
// Pure.
import type { Hardware, HardwareKey } from "../surface/profile.ts";

/** A step of the check. `intro` and `done` frame the six that each answer one guess. */
export type CheckStep = "intro" | "hold" | "release" | "rebuild" | "update" | "glyphs" | "levels" | "mic" | "done";

export const CHECK_STEPS: readonly CheckStep[] = ["intro", "hold", "release", "rebuild", "update", "glyphs", "levels", "mic", "done"];

/** What a step found, and how, in words for the table. */
export interface Finding {
  value: boolean;
  how: string;
}

export type Findings = Partial<Record<HardwareKey, Finding>>;

/** The numbers the check runs by. */
export const CHECK = {
  /** How long the release step waits for the release after a hold arrived. */
  releaseWaitMs: 3_000,
  /**
   * Rebuilds timed. A median at or under `rebuildFastMs` is quick. Even, so the step ends on its
   * text page, which the update step then changes in place: its first paint is already a sample.
   */
  rebuildSamples: 6,
  rebuildFastMs: 250,
  /** Text updates timed. A median at or under `updateFastMs` is quick. Even measured about 59 ms. */
  updateSamples: 8,
  updateFastMs: 150,
  /** A timing step that saw no paint land in this long gives up, and the answer is no. */
  timingWaitMs: 10_000,
  /** How long the mic step holds the mic open, and the share of the expected 100 ms frames that is yes. */
  micMs: 60_000,
  micShare: 0.9,
};

/**
 * The guesses the check answers, in the order it asks, each with its row in docs/ASSUMPTIONS.md
 * and what yes and no mean in the table.
 */
export const CHECKED: readonly { key: HardwareKey; assumption: string; yes: string; no: string }[] = [
  { key: "hold", assumption: "Plain hold reaches the app", yes: "Reaches the app", no: "Does not reach the app" },
  { key: "release", assumption: "Release event can go missing", yes: "Arrives", no: "Goes missing" },
  { key: "rebuild", assumption: "Rebuild is slow and flickers", yes: "Quick", no: "Slow" },
  { key: "update", assumption: "Text update takes about 59 ms", yes: "Quick", no: "Slow" },
  { key: "glyphs", assumption: "Font has only ASCII", yes: "Draws accents and curly quotes", no: "ASCII only" },
  { key: "levels", assumption: "Text brightness steps show", yes: "Dim lines look dimmer", no: "All lines look the same" },
  { key: "openMic", assumption: "The mic can stay open while the display is awake", yes: "Audio kept coming", no: "Audio stopped or thinned" },
];

/** The mic step's finding: the 100 ms frames that arrived in its minute against those expected. */
export function heard(frames: number): Finding {
  const expected = CHECK.micMs / 100;
  const enough = Math.ceil(expected * CHECK.micShare);
  return { value: frames >= enough, how: `${frames} of ${expected} frames in ${CHECK.micMs / 1000} s; ${enough} or more is yes` };
}

/** The middle sample, the lower of the two middles for an even count. */
export function median(samples: readonly number[]): number | null {
  if (!samples.length) return null;
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)]!;
}

/** A timing step's finding from its samples. */
export function timed(samples: readonly number[], fastMs: number, what: string): Finding {
  const m = median(samples);
  if (m === null) return { value: false, how: `no ${what} landed in ${CHECK.timingWaitMs / 1000} s` };
  return { value: m <= fastMs, how: `median ${m} ms over ${samples.length} ${what}s, quick is ${fastMs} ms or less` };
}

/** The switches a finished check sets. A guess it could not test keeps the answer it had. */
export function verdict(found: Findings, fallback: Hardware): Hardware {
  const pick = (k: HardwareKey) => found[k]?.value ?? fallback[k];
  return { glyphs: pick("glyphs"), hold: pick("hold"), levels: pick("levels"), openMic: pick("openMic"), rebuild: pick("rebuild"), release: pick("release"), update: pick("update") };
}

const cell = (s: string) => s.replace(/\|/g, "/").replace(/\s+/g, " ").trim();

/** The filled table, as Markdown to paste into an issue. `where` says which surface it ran on. */
export function report(found: Findings, at: number, where: string): string {
  const rows = CHECKED.map(({ key, assumption, yes, no }) => {
    const f = found[key];
    return `| ${assumption} | ${f ? (f.value ? yes : no) : "Not checked"} | ${cell(f?.how ?? "")} | \`${key}\` ${f ? (f.value ? "on" : "off") : "unchanged"} |`;
  });
  return [
    `First-day check, ${new Date(at).toISOString().slice(0, 16).replace("T", " ")} UTC, on ${where}.`,
    "",
    "| Assumption | Result | How the check knew | Switch |",
    "|---|---|---|---|",
    ...rows,
  ].join("\n");
}
