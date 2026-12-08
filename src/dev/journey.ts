// The journey page: the real app, plus a tap on the bridge that reports every page it paints to
// `scripts/verify.ts`, and a hand that clicks and types on the phone page by its visible labels.
// Glasses input still comes only from the simulator. Read-only toward the app: nothing here
// dispatches a msg or sets state.
//
//   bun scripts/verify.ts run <journey>     # starts the simulator on /dev/journey.html?ctl=<port>
import { waitForEvenAppBridge } from "@evenrealities/even_hub_sdk";
import { log, startApp } from "../app/start.ts";
import { evenSurface } from "../surface/even/index.ts";

type Shown = { id: number; name: string; capture: boolean } & ({ kind: "text"; text: string } | { kind: "list"; items: string[] });
interface Box {
  containerID?: number;
  containerName?: string;
  isEventCapture?: number;
  content?: string;
  itemContainer?: { itemName?: string[] };
}

const ctl = `http://127.0.0.1:${new URLSearchParams(location.search).get("ctl")}`;
const post = (path: string, body: unknown) =>
  fetch(`${ctl}${path}`, { method: "POST", body: JSON.stringify(body) }).catch(() => undefined);

const bridge = await waitForEvenAppBridge();
const shown = new Map<string, Shown>();
let seq = 0;
const report = (call: string) => post("/paint", { seq: ++seq, call, containers: [...shown.values()].sort((a, b) => a.id - b.id) });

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

// ---- the hand on the phone page

const root = () => document.getElementById("phone") ?? document.body;
const said = (el: Element) => (el.textContent ?? "").replace(/\s+/g, " ").trim();

function find(selector: string, name: string): HTMLElement {
  const all = [...root().querySelectorAll<HTMLElement>(selector)];
  const hit = all.find((el) => said(el) === name) ?? all.find((el) => said(el).includes(name));
  if (!hit) throw new Error(`no ${selector} says "${name}"; the page says: ${said(root()).slice(0, 300)}`);
  return hit;
}

function field(label: string): HTMLInputElement | HTMLSelectElement {
  const box = find("label", label);
  const input = box.querySelector<HTMLInputElement | HTMLSelectElement>("input, select, textarea");
  if (!input) throw new Error(`label "${label}" holds no field`);
  return input;
}

const OPS: Record<string, (arg: Record<string, string>) => string> = {
  text: () => root().innerText,
  click(arg) {
    find("button, [data-action], summary, a", arg.name!).click();
    return "clicked";
  },
  fill(arg) {
    const input = field(arg.label!);
    input.value = arg.value!;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return input.value;
  },
  toggle(arg) {
    const input = field(arg.label!) as HTMLInputElement;
    input.click();
    return String(input.checked);
  },
};

async function hand() {
  for (;;) {
    const job = await fetch(`${ctl}/next`).then((r) => r.json() as Promise<{ id?: number; op?: string; arg?: Record<string, string> }>, () => null);
    if (!job) {
      await new Promise((r) => setTimeout(r, 500));
      continue;
    }
    if (job.id === undefined) continue;
    let result: { ok: boolean; value: string };
    try {
      const op = OPS[job.op ?? ""];
      if (!op) throw new Error(`unknown phone op "${job.op}"`);
      result = { ok: true, value: op(job.arg ?? {}) };
    } catch (e) {
      result = { ok: false, value: String(e) };
    }
    await post(`/done?id=${job.id}`, result);
  }
}

void hand();
void evenSurface(log)
  .then(startApp)
  .catch((e) => log(`fatal: ${String(e)}`));
