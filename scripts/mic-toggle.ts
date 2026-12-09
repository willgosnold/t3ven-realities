#!/usr/bin/env bun
// Does the simulator leave a capture running when the mic is turned back on soon after it was
// turned off? Drives labs/mic-toggle.html: for each gap, a fresh simulator on the lab page with the
// fake mic (scripts/ear-sim-mic.ts), then taps. Each tap turns the mic off, waits the gap and turns
// it on. After each tap this counts the simulator's capture threads (`cpal_alsa_in`): one is right,
// more is a capture left running beside the new one. --app sends the toggles through the app's own
// mic port instead of straight to the bridge. Linux only. Results: docs/labs/mic-toggle.md.
//
//   bun scripts/mic-toggle.ts [--taps 5] [--app] 0 30 100 300
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { repoRoot } from "./lib/tag.ts";

const { values, positionals } = parseArgs({ options: { taps: { type: "string", default: "5" }, app: { type: "boolean", default: false } }, allowPositionals: true });
const gaps = positionals.length ? positionals.map(Number) : [0, 30, 100, 300];
const sim = (...args: string[]) => spawnSync("bun", [join(repoRoot, "scripts/sim.ts"), ...args], { cwd: repoRoot, encoding: "utf8", env: { ...process.env, ALSA_CONFIG_PATH: join(repoRoot, ".sim/asound.conf") } });
const read = (f: string) => (existsSync(f) ? readFileSync(f, "utf8") : "");

/** The simulator binary serving this checkout's automation port. */
function simulatorPid(): string | null {
  const port = JSON.parse(read(join(repoRoot, ".sim/state.json")) || "{}").simPort;
  for (const pid of readdirSync("/proc").filter((p) => /^\d+$/.test(p))) {
    const cmd = read(`/proc/${pid}/cmdline`).split("\0");
    if (cmd[0]?.includes("sim-linux-x64") && cmd[cmd.indexOf("--automation-port") + 1] === String(port)) return pid;
  }
  return null;
}
const captures = (pid: string) => readdirSync(`/proc/${pid}/task`).filter((t) => read(`/proc/${pid}/task/${t}/comm`).trim() === "cpal_alsa_in").length;

const feeder = spawn("bun", [join(repoRoot, "scripts/ear-sim-mic.ts"), "serve"], { cwd: repoRoot, stdio: "ignore" });
try {
  await Bun.sleep(1000);
  for (const gap of gaps) {
    if (sim("up", "--path", `/labs/mic-toggle.html?gap=${gap}${values.app ? "&app=1" : ""}`).status !== 0) throw new Error("the simulator did not start; see .sim/*.log");
    await Bun.sleep(5000);
    const pid = simulatorPid();
    if (!pid) throw new Error("no simulator process for this checkout");
    const counts: number[] = [];
    for (let i = 0; i < Number(values.taps); i++) {
      sim("input", "click");
      await Bun.sleep(2500);
      counts.push(captures(pid));
    }
    console.log(`${values.app ? "app's mic port, " : ""}gap ${gap} ms: capture threads after each toggle: ${counts.join(" ")}`);
    sim("down");
  }
} finally {
  feeder.kill();
}
