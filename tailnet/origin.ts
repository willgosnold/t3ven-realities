// Where a service finds T3. On T3's own machine it reads the address T3 writes to its runtime file
// before every connect, so it follows T3 to a new address or port with nobody in the loop. A copy
// of the address frozen in an env file is what kept the services off T3 for 74 minutes on
// 2026-12-09, when T3 moved from the tailnet address to 127.0.0.1. Node only: the browser's
// clients take a fixed origin.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { T3Options } from "../src/t3/client.ts";

export const DEFAULT_RUNTIME_FILE = join(homedir(), ".t3/userdata/server-runtime.json");

export interface T3Origin {
  /** T3's address now. Throws, saying why, when there is none to try. */
  origin(): string;
  /** Where the address comes from, for the service's first log line. */
  from: string;
}

/** The origin T3 wrote to its runtime file. Read whole each time: T3 rewrites it when it starts. */
function readRuntime(file: string): string {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (e) {
    const code = (e as { code?: string }).code;
    throw new Error(code === "ENOENT" ? `T3's runtime file ${file} is missing: is T3 running?` : `T3's runtime file ${file} could not be read: ${code ?? String(e)}`);
  }
  let origin: unknown;
  try {
    origin = (JSON.parse(text) as { origin?: unknown } | null)?.origin;
  } catch {
    throw new Error(`T3's runtime file ${file} is not JSON`);
  }
  if (typeof origin !== "string" || !/^https?:\/\/./.test(origin)) throw new Error(`T3's runtime file ${file} names no origin`);
  return origin.replace(/\/+$/, "");
}

/**
 * T3's address for a service, first match wins:
 * - `T3VEN_T3_ORIGIN`: pinned, for a service whose T3 runs on another machine.
 * - `T3_RUNTIME_FILE`: read again before every connect. The systemd units set it, so a service on
 *   T3's machine follows T3 whatever a checkout's `.env.local` says.
 * - `VITE_T3_ORIGIN`: pinned, for a dev checkout and a journey's fake T3.
 * - none of them: T3's default runtime file, read again before every connect.
 */
export function t3Origin(env: Record<string, string | undefined> = process.env): T3Origin {
  const pinned = (origin: string, name: string): T3Origin => ({ origin: () => origin.replace(/\/+$/, ""), from: `${origin} (${name})` });
  const follow = (file: string): T3Origin => ({ origin: () => readRuntime(file), from: `T3's runtime file ${file}, read before every connect` });
  if (env.T3VEN_T3_ORIGIN) return pinned(env.T3VEN_T3_ORIGIN, "T3VEN_T3_ORIGIN");
  if (env.T3_RUNTIME_FILE) return follow(env.T3_RUNTIME_FILE);
  if (env.VITE_T3_ORIGIN) return pinned(env.VITE_T3_ORIGIN, "VITE_T3_ORIGIN");
  return follow(DEFAULT_RUNTIME_FILE);
}

/**
 * A service's log of its hold on T3: a line when it is found, when it is lost, and when the reason
 * it cannot connect changes. Never a line per attempt: a T3 that stays away is one line, not four
 * a minute.
 */
export function t3Log(say: (line: string) => void): Required<Pick<T3Options, "onStatus" | "onProblem">> {
  let live = false;
  return {
    onStatus(s) {
      if (s === "live") say("t3: live");
      else if (live) say("t3: lost");
      live = s === "live";
    },
    onProblem(p) {
      if (p) say(`t3: cannot connect, ${p.kind}: ${p.detail}`);
    },
  };
}
