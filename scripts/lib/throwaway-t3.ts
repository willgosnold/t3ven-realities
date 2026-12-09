// Throwaway real T3 servers for proofs, never the operator's: each with a temporary home and a
// loopback port, removed when the process exits, pass or fail. Used by scripts/machines-real.ts and
// scripts/t3po-machines-real.ts.
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import type { Origin } from "../../src/config/session.ts";
import { connectT3, type T3Client } from "../../src/t3/client.ts";
import type { ShellItem } from "../../src/t3/types.ts";

/** The binary given, else the newest nightly under ~/.t3/runtime/versions. */
export function t3Binary(given?: string): string {
  if (given) return given;
  const versions = join(homedir(), ".t3/runtime/versions");
  return join(versions, readdirSync(versions).filter((v) => v.includes("nightly")).sort().at(-1)!, "t3");
}

export interface Throwaway {
  name: string;
  origin: Origin;
  home: string;
  /** Stops the server and keeps its home, so `restart` brings it back on the same port. */
  stop(): void;
  restart(): Promise<void>;
}

const made: { proc: ChildProcess | null; home: string }[] = [];
process.on("exit", () => {
  for (const s of made) {
    s.proc?.kill("SIGTERM");
    rmSync(s.home, { recursive: true, force: true });
  }
});
// A run stopped from outside still takes its servers down.
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => process.exit(130));

const freePort = () => {
  const s = Bun.serve({ port: 0, fetch: () => new Response() });
  const p = s.port!;
  s.stop(true);
  return p;
};

/** A T3 server of its own: its own home and port on loopback. */
export async function throwawayServer(bin: string, name: string): Promise<Throwaway> {
  const home = mkdtempSync(join(tmpdir(), `t3ven-${name}-`));
  const port = freePort();
  const origin = `http://127.0.0.1:${port}` as Origin;
  const entry = { proc: null as ChildProcess | null, home };
  made.push(entry);
  async function start() {
    entry.proc = spawn(bin, ["serve", "--base-dir", home, "--port", String(port), "--host", "127.0.0.1", "--no-browser"], {
      env: { ...process.env, T3CODE_HOME: home },
      stdio: "ignore",
    });
    for (let i = 0; i < 120; i++) {
      if (await fetch(`${origin}/.well-known/t3/environment`).then((r) => r.ok, () => false)) return;
      await Bun.sleep(500);
    }
    throw new Error(`${name} never answered at ${origin}`);
  }
  await start();
  return {
    name,
    origin,
    home,
    stop() {
      entry.proc?.kill("SIGTERM");
      entry.proc = null;
    },
    restart: start,
  };
}

/** The t3 CLI against one throwaway server's home. Throws with its stderr on failure. */
export function cli(bin: string, home: string, args: string[], input?: string): string {
  const r = spawnSync(bin, [...args, "--base-dir", home], { env: { ...process.env, T3CODE_HOME: home }, encoding: "utf8", input, maxBuffer: 64 << 20 });
  if (r.status !== 0) throw new Error(`t3 ${args.slice(0, 3).join(" ")} failed: ${(r.stderr || r.stdout).trim().slice(0, 400)}`);
  return r.stdout;
}

export const adminToken = (bin: string, home: string) => cli(bin, home, ["auth", "session", "issue", "--ttl", "30m", "--token-only"]).trim();

/** A client of ours on the server, once its socket is live. */
export async function live(origin: Origin, token: string, onShellItems?: (items: ShellItem[]) => void): Promise<T3Client> {
  let ready!: () => void;
  const up = new Promise<void>((r) => (ready = r));
  const client = connectT3({ origin, token, onStatus: (s) => s === "live" && ready(), ...(onShellItems && { onShellItems }) });
  await Promise.race([up, Bun.sleep(10_000).then(() => Promise.reject(new Error(`${origin} never went live`)))]);
  return client;
}

/**
 * Linked environments on, as the operator turns it on once in Settings > Labs, and the server
 * named after its role: on one host every throwaway server would otherwise take the host's name.
 */
export async function enableLinks(bin: string, s: Throwaway): Promise<void> {
  const admin = await live(s.origin, adminToken(bin, s.home));
  await admin.request("server.updateSettings", { patch: { linkedEnvironmentsEnabled: true, environmentName: s.name } });
  admin.close();
}

/** `from` links to `to` at full access with a pairing code from `to`, as the operator does in Settings > Connections. */
export async function link(bin: string, from: Throwaway, to: Throwaway): Promise<{ environmentId: string; label: string }> {
  const code = JSON.parse(cli(bin, to.home, ["auth", "pairing", "create", "--ttl", "5m", "--json"])) as { credential?: string; code?: string };
  const pairingCode = code.credential ?? code.code;
  if (!pairingCode) throw new Error(`t3 auth pairing create printed no code: ${JSON.stringify(code)}`);
  const admin = await live(from.origin, adminToken(bin, from.home));
  try {
    return (await admin.request("peerLinks.link", { url: to.origin, pairingCode, access: "full-access" })) as { environmentId: string; label: string };
  } finally {
    admin.close();
  }
}
