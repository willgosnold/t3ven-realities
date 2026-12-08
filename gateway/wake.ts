// The operator's wake phrases, kept with the gateway so every surface shares one list: the
// glasses and pocket read it, the phone page edits it, the door routes by it (docs/WAKE.md).
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { parseWakePhrases, WAKE_DEFAULTS } from "../src/voice/address.ts";

export const wakeFile = (): string =>
  process.env.T3VEN_WAKE_FILE ?? join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "t3ven", "wake.json");

/** The phrases in `file`, or the defaults when it is missing or unreadable. */
export function loadWake(file: string | undefined, log: (line: string) => void = () => {}): string[] {
  if (!file || !existsSync(file)) return [...WAKE_DEFAULTS];
  try {
    const parsed = parseWakePhrases((JSON.parse(readFileSync(file, "utf8")) as { phrases?: unknown }).phrases);
    if (parsed.ok) return parsed.phrases;
    log(`wake: ${file}: ${parsed.reason}; using the defaults`);
  } catch (e) {
    log(`wake: ${file} is not JSON (${String(e)}); using the defaults`);
  }
  return [...WAKE_DEFAULTS];
}

/** Writes the phrases whole, so a crash mid-write leaves the old list. */
export function saveWake(file: string | undefined, phrases: readonly string[]): void {
  if (!file) return;
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify({ phrases }, null, 2) + "\n");
  renameSync(tmp, file);
}
