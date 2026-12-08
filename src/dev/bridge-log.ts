// Dev harness: the real app, with every paint call to the bridge logged to the console, so
// `bun scripts/sim.ts console` shows whether an update was a text upgrade or a rebuild.
//
//   bun scripts/sim.ts up --path /dev/bridge-log.html [--fake <scenario>]
import { waitForEvenAppBridge } from "@evenrealities/even_hub_sdk";
import { log, startApp } from "../app/start.ts";
import { evenSurface } from "../surface/even/index.ts";

const PAINTS = ["createStartUpPageContainer", "rebuildPageContainer", "textContainerUpgrade"] as const;

const bridge = await waitForEvenAppBridge();
for (const name of PAINTS) {
  const call = bridge[name].bind(bridge) as (arg: { containerName?: string; content?: string }) => Promise<unknown>;
  (bridge as unknown as Record<string, unknown>)[name] = (arg: { containerName?: string; content?: string }) => {
    const lines = arg.content?.split("\n") ?? [];
    const what = arg.containerName ? ` ${arg.containerName}: ${lines.length} lines, last ${JSON.stringify(lines.at(-1))}` : "";
    console.log(`[bridge] ${name}${what}`);
    return call(arg);
  };
}
void evenSurface(log)
  .then(startApp)
  .catch((e) => log(`fatal: ${String(e)}`));
