// Proves the protocol path against the live server, no simulator. Reads .env.local (bun loads it).
import { connectT3 } from "../src/t3/client.ts";
import { applyShellItems, emptyShell, initialHud, render } from "../src/hud/model.ts";

const origin = process.env.VITE_T3_ORIGIN;
const token = process.env.VITE_T3_TOKEN;
if (!origin || !token) throw new Error("Missing VITE_T3_ORIGIN / VITE_T3_TOKEN. Run scripts/dev-env.sh.");

let shell = emptyShell();
const done = new Promise<void>((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error("timed out waiting for synchronized")), 15_000);
  const client = connectT3({
    origin,
    token,
    onStatus: (s) => console.error(`[status] ${s}`),
    onShellItems(items) {
      shell = applyShellItems(shell, items);
      if (items.some((i) => i.kind === "synchronized")) {
        clearTimeout(timer);
        client.close();
        resolve();
      }
    },
  });
});

await done;
const page = render({ ...initialHud(), shell, connection: "live" });
console.log(`threads in shell: ${shell.threads.size}, projects: ${shell.projects.size}, sequence: ${shell.sequence}`);
if (page.kind === "list") page.items.forEach((item, i) => console.log(`${String(i).padStart(2)}| ${item}`));
process.exit(0);
