// The hardware answers on the phone page, the last first-day check, and where they live between
// launches: under a key of their own per surface, so a check in pocket never sets the glasses'
// switches, nor the reverse. The Even app keeps the glasses' in its bridge storage, and pocket
// keeps its own in the browser's.
import type { Refused } from "../config/refused.ts";
import type { Store } from "../config/session.ts";
import { CHECKED, report, verdict, type Findings } from "../hud/check.ts";
import { decodeHardware, HARDWARE_KEYS, type Hardware, type HardwareKey } from "../surface/profile.ts";
import type { SurfaceKind } from "../surface/surface.ts";

/** A finished first-day check: when, where, and what it found. */
export interface CheckRun {
  at: number;
  surface: SurfaceKind;
  found: Findings;
}

export interface HardwareSettings {
  hardware: Hardware;
  last: CheckRun | null;
}

/** The surface's own key. */
export const hardwareKey = (surface: SurfaceKind): string => `t3ven.hardware.${surface}.v1`;

/** What a surface has before anyone answers: its profile's answers, and no check. */
export const unchecked = (hardware: Hardware): HardwareSettings => ({ hardware, last: null });

function decodeRun(v: unknown): CheckRun | null {
  if (typeof v !== "object" || v === null) return null;
  const r = v as Record<string, unknown>;
  if (typeof r.at !== "number" || (r.surface !== "glasses" && r.surface !== "pocket")) return null;
  const raw = (typeof r.found === "object" && r.found) || {};
  const found: Findings = {};
  for (const k of HARDWARE_KEYS) {
    const f = (raw as Record<string, unknown>)[k] as { value?: unknown; how?: unknown } | undefined;
    if (typeof f?.value === "boolean" || f?.value === null) found[k] = { value: f.value, how: typeof f.how === "string" ? f.how : "" };
  }
  return { at: r.at, surface: r.surface, found };
}

/** The surface's stored answers, each missing one taken from `starts`, the surface profile's own. */
export async function loadHardware(store: Store, surface: SurfaceKind, starts: Hardware): Promise<HardwareSettings> {
  const raw = await store.get(hardwareKey(surface)).catch(() => null);
  try {
    const v = (raw ? JSON.parse(raw) : {}) as { hardware?: unknown; last?: unknown };
    return { hardware: decodeHardware(v.hardware, starts), last: decodeRun(v.last) };
  } catch {
    return unchecked(starts);
  }
}

export const saveHardware = (store: Store, surface: SurfaceKind, settings: HardwareSettings): Promise<void> =>
  store.set(hardwareKey(surface), JSON.stringify(settings));

/** The settings after a check: its answers become the switches. */
export const afterCheck = (run: CheckRun, was: Hardware): HardwareSettings => ({ hardware: verdict(run.found, was), last: run });

const WHERE: Record<SurfaceKind, string> = { glasses: "the G2 glasses", pocket: "pocket in a phone browser, so a simulation, not the glasses" };

/** The switches in the order the check asks about them. */
export const SWITCH_ORDER: readonly HardwareKey[] = CHECKED.map((c) => c.key);

const said = (value: boolean | null) => (value === null ? "not answered" : value ? "yes" : "no");

/** What the last check found, in one line: `Hold reaches the app: yes. Letting go arrives: no.` */
export const summaryOf = (run: CheckRun): string =>
  SWITCH_ORDER.filter((k) => run.found[k]).map((k) => `${SWITCHES[k].title}: ${said(run.found[k]!.value)}.`).join(" ");

/**
 * The last check's table, to paste into an issue, with one row read live from the T3 machine: the
 * pages it refused with the operator's login, which is how a glasses page that could not pair shows.
 * Null: they could not be read.
 */
export function reportOf(run: CheckRun, refused: readonly Refused[] | null = null): string {
  const result = !refused ? "Not read" : refused.length ? refused.map((r) => `Refused ${r.origin} ${r.count} ${r.count === 1 ? "time" : "times"} (${r.by.join(", ")})`).join("; ") : "Nothing refused";
  return `${report(run.found, run.at, WHERE[run.surface])}\n| The T3 machine takes this app's requests over your tailnet | ${result} | pages refused with your login, read when this table was drawn | \`origins\` in tailnet.json, or Allow on the phone page |`;
}

/** Each switch on the phone page: its name and one plain sentence. */
export const SWITCHES: Record<HardwareKey, { title: string; sub: string }> = {
  glyphs: { title: "Font draws accents", sub: "Accents and curly quotes show as written. Off: all text folds to plain ASCII." },
  hold: { title: "Hold reaches the app", sub: "A plain hold talks. Off: nothing offers a hold, only the Talk rows. A hold that does arrive still talks." },
  levels: { title: "Dim text looks dimmer", sub: "The strip and hints are dim. Off: every line is drawn at full brightness." },
  openMic: { title: "Mic can stay open", sub: "Audio keeps coming while the display is awake, so the app can listen for T-3PO's name. Off: the mic opens only when you talk." },
  rebuild: { title: "Page rebuilds are quick", sub: "Menus are the glasses' own lists, and a new list's highlight starts on its first row. Off: menus are text with a cursor, and a page that changes on its own redraws within 2 s." },
  release: { title: "Letting go arrives", sub: "The voice page says let go when done. Off: it says tap; a tap or 2 s of silence ends it." },
  swipeNext: {
    title: "Swipes go the way Even says",
    sub: "The swipe Even calls down moves to the next row or card. Off: the app turns its swipes round. The glasses' own lists move their highlight themselves, and no switch turns them.",
  },
  swipeSteps: {
    title: "A long swipe moves further",
    sub: "A long swipe sends more events than a short one, so it moves several rows or cards. Off: one swipe moves one, however many events it sends.",
  },
  update: { title: "Text updates are quick", sub: "Tickers and your words while you speak move every 0.3 s. Off: once a second." },
};
