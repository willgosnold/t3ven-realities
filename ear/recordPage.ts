// The recorder page (src/labs/ear/record.ts) as one self-contained HTML document, so it works
// behind a proxy that mounts the ear under a path prefix: no asset URLs to resolve.
import { join } from "node:path";

export async function recordPage(): Promise<string> {
  const built = await Bun.build({ entrypoints: [join(import.meta.dir, "../src/labs/ear/record.ts")], target: "browser", minify: true, env: "disable" });
  if (!built.success) throw new Error(`recorder page build failed: ${built.logs.join("\n")}`);
  const js = (await built.outputs[0]!.text()).replace(/<\/script/gi, "<\\/script");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Ear recorder</title></head><body><script type="module">${js}</script></body></html>`;
}
