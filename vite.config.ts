import { readdirSync } from "node:fs";
import { defineConfig } from "vite";

// Every html page under labs/ and dev/ is a build entry, so adding a page never edits this file.
const pages = (dir: string): string[] => {
  try {
    return readdirSync(dir).filter((f) => f.endsWith(".html")).map((f) => `${dir}/${f}`);
  } catch {
    return [];
  }
};

export default defineConfig({
  base: "./",
  build: { target: "es2022", rollupOptions: { input: ["index.html", "pocket.html", ...pages("labs"), ...pages("dev")] } },
});
