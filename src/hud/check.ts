// The first-day check, as data: its steps in order, what each finds, the numbers it judges
// timings by, and the table the operator pastes into an issue. The screen is ./screens/check.ts.
// Pure.
import { SETTLE, type Hardware, type HardwareKey } from "../surface/profile.ts";
import type { Source } from "./state.ts";

/** A step of the check. `intro` and `done` frame the eight that each answer a guess or two. */
export type CheckStep = "intro" | "hold" | "release" | "rebuild" | "update" | "glyphs" | "levels" | "swipe" | "mic" | "done";

export const CHECK_STEPS: readonly CheckStep[] = ["intro", "hold", "release", "rebuild", "update", "glyphs", "levels", "swipe", "mic", "done"];

/**
 * What a step found, and how, in words for the table. Null: the step ran and could not tell, as
 * when too few swipes came, and the switch keeps the answer it had.
 */
export interface Finding {
  value: boolean | null;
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
  /** The swipe step: short swipes, then long ones, the same way. */
  shortSwipes: 3,
  longSwipes: 3,
  /** How long the swipe step waits for its swipes, and for the last swipe's events once it starts. */
  swipeWaitMs: 45_000,
  swipeSettleMs: 1_500,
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
  { key: "swipeNext", assumption: "Swipe down sends SCROLL_BOTTOM_EVENT", yes: "Event 2 is next, as Even says", no: "Event 1 is next: turned round" },
  { key: "swipeSteps", assumption: "One swipe can send several scroll events", yes: "A long swipe sends more", no: "Count does not track length" },
  { key: "openMic", assumption: "The mic can stay open while the display is awake", yes: "Audio kept coming", no: "Audio stopped or thinned" },
];

/** The mic step's finding: the 100 ms frames that arrived in its minute against those expected. */
export function heard(frames: number): Finding {
  const expected = CHECK.micMs / 100;
  const enough = Math.ceil(expected * CHECK.micShare);
  return { value: frames >= enough, how: `${frames} of ${expected} frames in ${CHECK.micMs / 1000} s; ${enough} or more is yes` };
}

/** A gesture the swipe step heard, as it arrived, in ms on the surface's clock. */
export type Heard = { kind: "scroll"; edge: "top" | "bottom"; source?: Source; at: number } | { kind: "tap"; at: number };

type Scroll = Extract<Heard, { kind: "scroll" }>;

/** The scrolls heard, as swipes: a scroll more than `SETTLE.burstMs` after the scroll before starts a new one. Taps are left out. */
export function swipesOf(heard: readonly Heard[]): Scroll[][] {
  const out: Scroll[][] = [];
  let last = -Infinity;
  for (const h of heard) {
    if (h.kind !== "scroll") continue;
    if (h.at - last > SETTLE.burstMs || !out.length) out.push([]);
    out.at(-1)!.push(h);
    last = h.at;
  }
  return out;
}

const EVENT = { top: "event 1 (Even's swipe up)", bottom: "event 2 (Even's swipe down)" } as const;
const SOURCE: Record<Source, string> = { ring: "the ring", right: "the right temple", left: "the left temple" };
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/**
 * The swipe step's two findings, from every gesture it heard. Its first three swipes are short
 * and the next three long, all towards the next line; later ones count for nothing.
 *
 * - `swipeNext`: a swipe goes the way its first event says. Yes when all three short swipes sent
 *   event 2, no when all sent event 1. Fewer than three, or short swipes that disagree, as a ring
 *   and a temple may, leave it unanswered, and `how` names what each source sent.
 * - `swipeSteps`: yes when each short swipe sent exactly one event and each long swipe two or
 *   more, so the count follows the swipe's length; no otherwise. Fewer than six leave it unanswered.
 *
 * Both `how`s count the taps that came while the operator only swiped, for the table.
 */
export function swipeFindings(heard: readonly Heard[]): Pick<Findings, "swipeNext" | "swipeSteps"> {
  const swipes = swipesOf(heard);
  const taps = heard.filter((h) => h.kind === "tap").length;
  const tapped = `; ${plural(taps, "tap")} came while you only swiped`;
  const short = swipes.slice(0, CHECK.shortSwipes);
  const long = swipes.slice(CHECK.shortSwipes, CHECK.shortSwipes + CHECK.longSwipes);
  const firsts = short.map((s) => s[0]!);
  const ways = new Set(firsts.map((f) => f.edge));
  const bySource = () =>
    [...new Set(firsts.map((f) => f.source))].map((src) => `${src ? SOURCE[src] : "an unnamed source"} sent ${[...new Set(firsts.filter((f) => f.source === src).map((f) => EVENT[f.edge]))].join(" and ")}`).join(", ");
  const from = () => [...new Set(firsts.map((f) => (f.source ? SOURCE[f.source] : null)).filter(Boolean))].join(" and ");
  const swipeNext: Finding =
    short.length < CHECK.shortSwipes
      ? { value: null, how: `${plural(short.length, "short swipe")} came, ${CHECK.shortSwipes} are needed${tapped}` }
      : ways.size > 1
        ? { value: null, how: `the short swipes disagreed: ${bySource()}${tapped}` }
        : { value: firsts[0]!.edge === "bottom", how: `the short swipes sent ${EVENT[firsts[0]!.edge]}${from() ? ` from ${from()}` : ""}${tapped}` };
  const counts = (group: Scroll[][]) => group.map((s) => s.length).join(", ");
  const swipeSteps: Finding =
    long.length < CHECK.longSwipes
      ? { value: null, how: `${plural(short.length + long.length, "swipe")} came, ${CHECK.shortSwipes + CHECK.longSwipes} are needed${tapped}` }
      : {
          value: short.every((s) => s.length === 1) && long.every((s) => s.length > 1),
          how: `short swipes sent ${counts(short)} events and long ones ${counts(long)}; yes is 1 for each short and 2 or more for each long${tapped}`,
        };
  return { swipeNext, swipeSteps };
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
  return {
    glyphs: pick("glyphs"), hold: pick("hold"), levels: pick("levels"), openMic: pick("openMic"), rebuild: pick("rebuild"),
    release: pick("release"), swipeNext: pick("swipeNext"), swipeSteps: pick("swipeSteps"), update: pick("update"),
  };
}

const cell = (s: string) => s.replace(/\|/g, "/").replace(/\s+/g, " ").trim();

/** The filled table, as Markdown to paste into an issue. `where` says which surface it ran on. */
export function report(found: Findings, at: number, where: string): string {
  const rows = CHECKED.map(({ key, assumption, yes, no }) => {
    const f = found[key];
    const result = !f ? "Not checked" : f.value === null ? "Not answered" : f.value ? yes : no;
    const set = !f || f.value === null ? "unchanged" : f.value ? "on" : "off";
    return `| ${assumption} | ${result} | ${cell(f?.how ?? "")} | \`${key}\` ${set} |`;
  });
  return [
    `First-day check, ${new Date(at).toISOString().slice(0, 16).replace("T", " ")} UTC, on ${where}.`,
    "",
    "| Assumption | Result | How the check knew | Switch |",
    "|---|---|---|---|",
    ...rows,
  ].join("\n");
}
