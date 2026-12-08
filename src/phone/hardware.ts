// The hardware answers on the phone page, the last first-day check, and where they live between
// launches.
import type { Store } from "../config/session.ts";
import { CHECKED, report, verdict, type Findings } from "../hud/check.ts";
import { decodeHardware, DEFAULT_HARDWARE, HARDWARE_KEYS, type Hardware, type HardwareKey } from "../surface/profile.ts";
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

const KEY = "t3ven.hardware.v1";

export const NO_CHECK: HardwareSettings = { hardware: DEFAULT_HARDWARE, last: null };

function decodeRun(v: unknown): CheckRun | null {
  if (typeof v !== "object" || v === null) return null;
  const r = v as Record<string, unknown>;
  if (typeof r.at !== "number" || (r.surface !== "glasses" && r.surface !== "pocket")) return null;
  const raw = (typeof r.found === "object" && r.found) || {};
  const found: Findings = {};
  for (const k of HARDWARE_KEYS) {
    const f = (raw as Record<string, unknown>)[k] as { value?: unknown; how?: unknown } | undefined;
    if (typeof f?.value === "boolean") found[k] = { value: f.value, how: typeof f.how === "string" ? f.how : "" };
  }
  return { at: r.at, surface: r.surface, found };
}

export async function loadHardware(store: Store): Promise<HardwareSettings> {
  const raw = await store.get(KEY).catch(() => null);
  try {
    const v = (raw ? JSON.parse(raw) : {}) as { hardware?: unknown; last?: unknown };
    return { hardware: decodeHardware(v.hardware), last: decodeRun(v.last) };
  } catch {
    return NO_CHECK;
  }
}

export const saveHardware = (store: Store, settings: HardwareSettings): Promise<void> => store.set(KEY, JSON.stringify(settings));

/** The settings after a check: its answers become the switches. */
export const afterCheck = (run: CheckRun, was: Hardware): HardwareSettings => ({ hardware: verdict(run.found, was), last: run });

const WHERE: Record<SurfaceKind, string> = { glasses: "the G2 glasses", pocket: "pocket in a phone browser, so a simulation, not the glasses" };

/** The switches in the order the check asks about them. */
export const SWITCH_ORDER: readonly HardwareKey[] = CHECKED.map((c) => c.key);

/** What the last check found, in one line: `Hold reaches the app: yes. Letting go arrives: no.` */
export const summaryOf = (run: CheckRun): string =>
  SWITCH_ORDER.filter((k) => run.found[k]).map((k) => `${SWITCHES[k].title}: ${run.found[k]!.value ? "yes" : "no"}.`).join(" ");

/** The last check's table, to paste into an issue. */
export const reportOf = (run: CheckRun): string => report(run.found, run.at, WHERE[run.surface]);

/** Each switch on the phone page: its name and one plain sentence. */
export const SWITCHES: Record<HardwareKey, { title: string; sub: string }> = {
  glyphs: { title: "Font draws accents", sub: "Accents and curly quotes show as written. Off: all text folds to plain ASCII." },
  hold: { title: "Hold reaches the app", sub: "A plain hold talks. Off: holds are ignored, and you talk with the Talk rows." },
  levels: { title: "Dim text looks dimmer", sub: "The strip and hints are dim. Off: every line is drawn at full brightness." },
  rebuild: { title: "Page rebuilds are quick", sub: "A menu that changes on its own redraws at once. Off: it waits up to 2 s and redraws once." },
  release: { title: "Letting go arrives", sub: "Letting go of a hold ends the recording. Off: a tap or 2 s of silence ends it." },
  update: { title: "Text updates are quick", sub: "Tickers and your words while you speak move every 0.3 s. Off: once a second." },
};
