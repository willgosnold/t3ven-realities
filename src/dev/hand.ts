// The hand a journey drives a page with: it clicks, types and reads by visible label, and reports
// every page the glasses (or pocket) were given to `scripts/verify.ts` on the `?ctl=` port.
// Read-only toward the app: nothing here dispatches a msg or sets state.

/** A container as the runner reads it, the same shape for the simulator and pocket. */
export type Shown = { id: number; name: string; capture: boolean } & ({ kind: "text"; text: string } | { kind: "list"; items: string[] });

const ctl = `http://127.0.0.1:${new URLSearchParams(location.search).get("ctl")}`;
const post = (path: string, body: unknown) => fetch(`${ctl}${path}`, { method: "POST", body: JSON.stringify(body) }).catch(() => undefined);

/** Counts on from the page's load time, so a reloaded page's paints still come after the old ones. */
let seq = Date.now() * 1000;
/** Tells the runner what is on the glasses now, and by which call it got there. */
export const report = (call: string, containers: Shown[]) => void post("/paint", { seq: ++seq, call, containers: [...containers].sort((a, b) => a.id - b.id) });

const said = (el: Element) => (el.textContent ?? "").replace(/\s+/g, " ").trim();

/** Runs the runner's phone ops on the page under `root` until the page closes. */
export async function hand(root: () => HTMLElement): Promise<never> {
  function find(selector: string, name: string): HTMLElement {
    const all = [...root().querySelectorAll<HTMLElement>(selector)];
    // What the operator can see first: a hidden card's button of the same name is not the one they tap.
    const shown = all.filter((el) => el.getClientRects().length > 0);
    const hit =
      shown.find((el) => said(el) === name) ?? all.find((el) => said(el) === name) ?? shown.find((el) => said(el).includes(name)) ?? all.find((el) => said(el).includes(name));
    if (!hit) throw new Error(`no ${selector} says "${name}"; the page says: ${said(root()).slice(0, 300)}`);
    return hit;
  }

  function field(label: string): HTMLInputElement | HTMLSelectElement {
    const box = find("label", label);
    const input = box.querySelector<HTMLInputElement | HTMLSelectElement>("input, select, textarea");
    if (!input) throw new Error(`label "${label}" holds no field`);
    return input;
  }

  const ops: Record<string, (arg: Record<string, string>) => string> = {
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
    reveal(arg) {
      const all = [...root().querySelectorAll<HTMLElement>("section, label, .row")].filter((el) => el.offsetParent !== null);
      const hit = all.find((el) => said(el).toLowerCase().startsWith(arg.name!.toLowerCase()));
      if (!hit) throw new Error(`nothing shown starts "${arg.name}"`);
      hit.scrollIntoView({ block: "start" });
      return "shown";
    },
    /** A cold start: the page loads again, and the app restores from the bridge's storage. */
    reload() {
      setTimeout(() => location.reload(), 200);
      return "reloading";
    },
    toggle(arg) {
      const input = field(arg.label!) as HTMLInputElement;
      input.click();
      return String(input.checked);
    },
  };

  for (;;) {
    const job = await fetch(`${ctl}/next`).then((r) => r.json() as Promise<{ id?: number; op?: string; arg?: Record<string, string> }>, () => null);
    if (!job) {
      await new Promise((r) => setTimeout(r, 500));
      continue;
    }
    if (job.id === undefined) continue;
    let result: { ok: boolean; value: string };
    try {
      const op = ops[job.op ?? ""];
      if (!op) throw new Error(`unknown phone op "${job.op}"`);
      result = { ok: true, value: op(job.arg ?? {}) };
    } catch (e) {
      result = { ok: false, value: String(e) };
    }
    await post(`/done?id=${job.id}`, result);
  }
}
