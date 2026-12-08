// The ear's model settings, kept in a small file beside its models (mode 0600), so every client
// sees the same ones. The correction applies from the next utterance; the engine from the next
// start, since loading another final model takes seconds and about 600 MB.
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { REVISE_WITHIN_MS } from "../src/voice/protocol.ts";
import { CORRECTION_DEFAULT, decodeCorrection, type Correction, type EarSettings } from "../src/voice/earSettings.ts";
import type { SwitchableReviser } from "./revise.ts";
import { FIXED_MODELS } from "./models.ts";
import { VOICES } from "./say.ts";

const COUNT = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];

/** The parts with no setting: the ear's partials and end of speech, and the lexicon probe's voices. */
const FIXED: EarSettings["fixed"] = [
  ...FIXED_MODELS.map(({ name, does }) => ({ name, does })),
  { name: `${COUNT[VOICES.length] ?? VOICES.length} Piper voices`, does: "speak each new word for the lexicon's nightly probe" },
];

interface Stored {
  correction: Correction;
  /** The engine to start with, or null for the `--engine` flag. */
  engine: string | null;
}

export function loadStored(file: string): Stored {
  try {
    const v = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    return { correction: decodeCorrection(v.correction) ?? CORRECTION_DEFAULT, engine: typeof v.engine === "string" ? v.engine : null };
  } catch {
    return { correction: CORRECTION_DEFAULT, engine: null };
  }
}

function save(file: string, s: Stored) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(s) + "\n", { mode: 0o600 });
  chmodSync(file, 0o600);
}

export interface EarSettingsControl {
  get(): EarSettings;
  /** Applies a change and keeps it. Throws with a reason the operator can read when it is not one. */
  put(change: unknown): EarSettings;
}

export function earSettings(opts: { file: string; reviser: SwitchableReviser; running: string; installed: readonly string[] }): EarSettingsControl {
  let stored = loadStored(opts.file);
  const get = (): EarSettings => ({
    correction: opts.reviser.current(),
    cutoffMs: REVISE_WITHIN_MS,
    engine: { running: opts.running, next: stored.engine ?? opts.running, installed: opts.installed },
    fixed: FIXED,
  });
  return {
    get,
    put(change) {
      const c = (change ?? {}) as { correction?: unknown; engine?: unknown };
      const correction = c.correction === undefined ? null : decodeCorrection(c.correction);
      if (c.correction !== undefined && !correction) throw new Error("correction is {model: haiku|sonnet|opus|off, effort: low|medium|high}");
      if (c.engine !== undefined && !opts.installed.includes(c.engine as string)) throw new Error(`engine is one of ${opts.installed.join(", ")}`);
      if (correction) opts.reviser.set(correction);
      stored = { correction: opts.reviser.current(), engine: c.engine === undefined ? stored.engine : (c.engine as string) };
      save(opts.file, stored);
      return get();
    },
  };
}
