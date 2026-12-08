// The operator's wake phrases, kept with the gateway so every surface shares one list: the
// glasses and pocket read it, the phone page edits it, the door routes by it (docs/WAKE.md).
// scripts/fake-t3.ts mounts the same route, as bob serves the gateway beside T3 at /t3po.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { parseWakePhrases, WAKE_DEFAULTS } from "../src/voice/address.ts";

export const wakeFile = (): string =>
  process.env.T3VEN_WAKE_FILE ?? join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "t3ven", "wake.json");

/** The phrases in `file`, or the defaults when it is missing or unreadable. */
function load(file: string | undefined, log: (line: string) => void): string[] {
  if (!file || !existsSync(file)) return [...WAKE_DEFAULTS];
  try {
    const parsed = parseWakePhrases((JSON.parse(readFileSync(file, "utf8")) as { phrases?: unknown }).phrases);
    if (parsed.ok) return parsed.phrases;
    log(`${file}: ${parsed.reason}; using the defaults`);
  } catch (e) {
    log(`${file} is not JSON (${String(e)}); using the defaults`);
  }
  return [...WAKE_DEFAULTS];
}

/** Writes the phrases whole, so a crash mid-write leaves the old list. */
function save(file: string | undefined, phrases: readonly string[]): void {
  if (!file) return;
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify({ phrases }, null, 2) + "\n");
  renameSync(tmp, file);
}

export interface WakeStore {
  phrases(): readonly string[];
  /** `GET /v1/wake` answers `{phrases}`; `PUT /v1/wake {phrases}` sets them, or answers 400 with why. */
  route(req: Request): Promise<Response>;
}

/** The phrases in `file`, defaults until the phone sets some. No file: kept in memory only. */
export function wakeStore(file: string | undefined, log: (line: string) => void = () => {}): WakeStore {
  let phrases = load(file, log);
  return {
    phrases: () => phrases,
    async route(req) {
      if (req.method === "GET") return Response.json({ phrases });
      if (req.method !== "PUT") return Response.json({ error: "GET or PUT" }, { status: 405 });
      const parsed = parseWakePhrases(((await req.json().catch(() => null)) as { phrases?: unknown } | null)?.phrases);
      if (!parsed.ok) return Response.json({ error: parsed.reason }, { status: 400 });
      save(file, parsed.phrases);
      phrases = parsed.phrases;
      log(`set ${phrases.length} phrases`);
      return Response.json({ phrases });
    },
  };
}
