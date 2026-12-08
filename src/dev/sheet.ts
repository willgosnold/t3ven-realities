// The contact sheet's page: paints one named state from src/dev/sheet-states.ts through the real
// view, layout and renderer, with no T3 behind it. `scripts/sheet.ts` runs a control server on the
// port in `?ctl=` and asks for each state in turn; the page says when the bridge has it.
import { waitForEvenAppBridge } from "@evenrealities/even_hub_sdk";
import { createBridgeQueue } from "../surface/even/bridge.ts";
import { createRenderer } from "../surface/even/render.ts";
import { devProfile } from "../surface/dev.ts";
import { G2 } from "../surface/profile.ts";
import { view } from "../hud/loop.ts";
import { SHEET } from "./sheet-states.ts";

const ctl = `http://127.0.0.1:${new URLSearchParams(location.search).get("ctl")}`;
const status = document.getElementById("status")!;
const bridge = await waitForEvenAppBridge();
const serial = createBridgeQueue();
const renderer = createRenderer(bridge, (m) => console.log(`sheet: ${m}`), devProfile(G2).menus, serial);

let shown = "";
async function poll() {
  const want = await fetch(`${ctl}/want`).then((r) => r.text(), () => "");
  if (want && want !== shown) {
    const row = SHEET.find((s) => s.name === want);
    if (row) renderer.paint(view(row.state()));
    await serial(async () => {});
    shown = want;
    status.textContent = `contact sheet: ${want}`;
    await fetch(`${ctl}/painted?name=${encodeURIComponent(want)}`, { method: "POST" }).catch(() => {});
  }
  setTimeout(poll, 100);
}
void poll();
