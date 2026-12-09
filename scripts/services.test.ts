import { expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { repoRoot } from "./lib/tag.ts";

/** Runs `services.sh remove` in a throwaway home, with systemctl and t3 stubbed on the PATH. */
function remove(): string {
  const home = mkdtempSync(join(tmpdir(), "t3ven-services-"));
  const config = join(home, ".config");
  const bin = join(home, "bin");
  mkdirSync(join(config, "t3ven"), { recursive: true });
  mkdirSync(join(home, ".cache", "t3ven-ear"), { recursive: true });
  mkdirSync(bin);
  for (const f of ["notify.env", "gateway.env", "digest.env", "gateway-secret", "notify-machines.json", "digest-machines.json"]) writeFileSync(join(config, "t3ven", f), "x\n");
  writeFileSync(join(home, ".cache", "t3ven-ear", "secret"), "x\n");
  const sessions = [
    { sessionId: "s-notify", client: { label: "t3ven-notify" } },
    { sessionId: "s-gateway", client: { label: "t3ven-gateway" } },
    { sessionId: "s-digest", client: { label: "t3ven-digest" } },
    { sessionId: "s-digest-machines", client: { label: "t3ven-digest-machines" } },
    { sessionId: "s-notify-machines", client: { label: "t3ven-notify-machines" } },
    { sessionId: "s-pocket", client: { label: "t3ven-pocket-pixel" } },
    { sessionId: "s-desk", client: { label: "T3 Code desk" } },
  ];
  const stub = (name: string, body: string) => {
    writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
  };
  stub("systemctl", "exit 0");
  stub("t3", `[ "$*" = "auth session list --json" ] && echo '${JSON.stringify(sessions)}'`);
  const run = Bun.spawnSync(["bash", join(repoRoot, "scripts", "services.sh"), "remove"], {
    env: { PATH: `${bin}:${process.env.PATH}`, HOME: home, XDG_CONFIG_HOME: config, XDG_CACHE_HOME: join(home, ".cache"), XDG_DATA_HOME: join(home, ".local", "share") },
  });
  expect(run.exitCode).toBe(0);
  return run.stdout.toString();
}

test("remove names every service session it leaves, the gateway's and the pocket's included, with the command that revokes it", () => {
  const out = remove();
  for (const id of ["s-notify", "s-gateway", "s-digest", "s-pocket", "s-digest-machines", "s-notify-machines"]) expect(out).toContain(`t3 auth session revoke ${id}`);
  expect(out).not.toContain("s-desk");
});

test("remove names every env file and secret it leaves, with the command that deletes it", () => {
  const out = remove();
  const rms = out.split("\n").filter((l) => l.trim().startsWith("rm "));
  for (const name of ["notify.env", "gateway.env", "digest.env", "gateway-secret", "notify-machines.json", "digest-machines.json"]) expect(rms.some((l) => l.endsWith(`/t3ven/${name}`))).toBe(true);
  expect(rms.some((l) => l.endsWith("/t3ven-ear/secret"))).toBe(true);
});
