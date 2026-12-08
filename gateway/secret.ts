// The phone's bearer secret: GATEWAY_SECRET if set, else a random one kept in a file outside git (mode 600).
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export const secretFile = (): string =>
  process.env.GATEWAY_SECRET_FILE ?? join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "t3ven", "gateway-secret");

export function gatewaySecret(): string {
  if (process.env.GATEWAY_SECRET) return process.env.GATEWAY_SECRET;
  const file = secretFile();
  if (!existsSync(file)) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, randomBytes(24).toString("hex") + "\n", { mode: 0o600 });
  }
  return readFileSync(file, "utf8").trim();
}
