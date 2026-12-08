// The journey page: the real app, plus a tap on the bridge that reports every page it paints to
// `scripts/verify.ts`, and a hand that clicks and types on the phone page by its visible labels.
// Glasses input still comes only from the simulator. Read-only toward the app: nothing here
// dispatches a msg or sets state.
//
//   bun scripts/verify.ts run <journey>     # starts the simulator on /dev/journey.html?ctl=<port>
import { waitForEvenAppBridge } from "@evenrealities/even_hub_sdk";
import { log, startApp } from "../app/start.ts";
import { evenSurface } from "../surface/even/index.ts";
import { hand, report as tell, type Shown } from "./hand.ts";
interface Box {
  containerID?: number;
  containerName?: string;
  isEventCapture?: number;
  content?: string;
  itemContainer?: { itemName?: string[] };
}

const bridge = await waitForEvenAppBridge();
const shown = new Map<string, Shown>();
const report = (call: string) => tell(call, [...shown.values()]);

function setPage(page: { textObject?: Box[]; listObject?: Box[] }) {
  shown.clear();
  for (const b of page.textObject ?? []) {
    shown.set(b.containerName ?? "", { id: b.containerID ?? 0, name: b.containerName ?? "", capture: b.isEventCapture === 1, kind: "text", text: b.content ?? "" });
  }
  for (const b of page.listObject ?? []) {
    const items = b.itemContainer?.itemName ?? [];
    shown.set(b.containerName ?? "", { id: b.containerID ?? 0, name: b.containerName ?? "", capture: b.isEventCapture === 1, kind: "list", items: [...items] });
  }
}

const tap = bridge as unknown as Record<string, (arg: never) => Promise<unknown>>;
for (const name of ["createStartUpPageContainer", "rebuildPageContainer"] as const) {
  const call = tap[name]!.bind(bridge);
  tap[name] = async (arg: never) => {
    const r = await call(arg);
    if (r === true || r === 0) {
      setPage(arg as { textObject?: Box[]; listObject?: Box[] });
      void report(name);
    }
    return r;
  };
}
const upgrade = tap.textContainerUpgrade!.bind(bridge);
tap.textContainerUpgrade = async (arg: never) => {
  const r = await upgrade(arg);
  const { containerName = "", content = "" } = arg as Box;
  const c = shown.get(containerName);
  if (r && c?.kind === "text") {
    shown.set(containerName, { ...c, text: content });
    void report("textContainerUpgrade");
  }
  return r;
};

void hand(() => document.getElementById("phone") ?? document.body);
void evenSurface(log)
  .then(startApp)
  .catch((e) => log(`fatal: ${String(e)}`));
