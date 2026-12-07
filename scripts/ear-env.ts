#!/usr/bin/env bun
// Points this checkout's .env.local at the local ear: VITE_EAR_URL and VITE_EAR_SECRET, the
// secret the ear itself uses (ear/secret.ts). Safe to rerun.
//
//   bun scripts/ear-env.ts [ws://127.0.0.1:8765]
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { earSecret } from "../ear/secret.ts";
import { repoRoot } from "./lib/tag.ts";

const file = join(repoRoot, ".env.local");
const values: Record<string, string> = { VITE_EAR_URL: process.argv[2] ?? "ws://127.0.0.1:8765", VITE_EAR_SECRET: earSecret() };
const kept = (existsSync(file) ? readFileSync(file, "utf8") : "").split("\n").filter((l) => l && !Object.keys(values).some((k) => l.startsWith(`${k}=`)));
writeFileSync(file, [...kept, ...Object.entries(values).map(([k, v]) => `${k}=${v}`)].join("\n") + "\n", { mode: 0o600 });
console.log(`wrote VITE_EAR_URL=${values.VITE_EAR_URL} and VITE_EAR_SECRET to ${file}`);
