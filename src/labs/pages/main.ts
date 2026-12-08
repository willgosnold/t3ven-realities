// Pages lab: paints sample pages through the real renderer, one per tap, with no T3 behind it.
// Open with `bun scripts/sim.ts up --path /labs/pages.html`.
import { waitForEvenAppBridge } from "@evenrealities/even_hub_sdk";
import { createRenderer } from "../../surface/even/render.ts";
import type { Page } from "../../hud/page.ts";
import { G2 } from "../../surface/profile.ts";

const rows = ["? web: which migration first", "! api: fix oauth redirect", "> web: refactor billing", "  docs: update readme"];

const PAGES: Page[] = [
  { strip: { text: "?1 !1 >1", aside: "live" }, body: { kind: "menu", items: rows.map((label) => ({ label })) } },
  {
    strip: { text: "web: which migration first", aside: "? 1/2" },
    body: { kind: "menu", detail: "Squash the two migrations, or keep them separate?", items: [{ label: "Squash" }, { label: "Keep separate" }] },
  },
  {
    strip: { text: "web: refactor billing", aside: "running" },
    body: { kind: "text", text: "Moved tax rounding into invoice.ts and added a test for the zero tax case.\n\n[2x: back]" },
  },
  { body: { kind: "menu", items: rows.map((label) => ({ label })) } },
];

const bridge = await waitForEvenAppBridge();
const renderer = createRenderer(bridge, console.log, G2.menus);
let i = 0;
renderer.paint(PAGES[0]!);
bridge.onEvenHubEvent((e) => {
  const ev = e.listEvent ?? e.textEvent ?? e.sysEvent;
  if (ev && (ev.eventType ?? 0) === 0) renderer.paint(PAGES[++i % PAGES.length]!);
});
