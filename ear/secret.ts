// The shared secret: EAR_SECRET if set, else a random one kept in the cache directory (mode 600).
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cacheDir } from "./models.ts";

export const secretFile = () => join(cacheDir(), "secret");

export function earSecret(): string {
  if (process.env.EAR_SECRET) return process.env.EAR_SECRET;
  const file = secretFile();
  if (!existsSync(file)) {
    mkdirSync(cacheDir(), { recursive: true });
    writeFileSync(file, randomBytes(24).toString("hex") + "\n", { mode: 0o600 });
  }
  return readFileSync(file, "utf8").trim();
}
