import { basename, join } from "node:path";

export const repoRoot = join(import.meta.dir, "..", "..");

/** Title prefix for demo threads this checkout launches. The dev HUD shows only these by default. */
export const demoTag = (): string => `t3ven demo ${basename(repoRoot)}`;
