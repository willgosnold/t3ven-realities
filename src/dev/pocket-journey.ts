// Pocket's journey page: the real pocket, plus a report of every page that lands on its canvas to
// `scripts/verify.ts`, and the hand that clicks and types on its Settings sheet by visible label.
// Input still comes only through the touch pad, which the runner drives over the DevTools protocol.
//
//   bun scripts/verify.ts run pocket     # starts pocket on /dev/pocket-journey.html?ctl=<port>
import "../surface/pocket/pocket.css";
import { log, startApp } from "../app/start.ts";
import type { Container } from "../hud/page.ts";
import { devProfile } from "../surface/dev.ts";
import { POCKET } from "../surface/profile.ts";
import { pocketSurface } from "../surface/pocket/index.ts";
import { mountSimulate } from "../surface/pocket/panel.ts";
import { hand, report, type Shown } from "./hand.ts";

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const sheet = byId("settings");
const setSheet = (open: boolean) => {
  sheet.hidden = !open;
  document.body.classList.toggle("sheet-open", open);
};
byId("open-settings").addEventListener("pointerdown", (e) => e.stopPropagation());
byId("open-settings").addEventListener("click", () => setSheet(true));
byId("close-settings").addEventListener("click", () => setSheet(false));

const shown = (c: Container): Shown =>
  c.kind === "text" ? { id: c.id, name: c.name, capture: c.capture, kind: "text", text: c.content } : { id: c.id, name: c.name, capture: c.capture, kind: "list", items: c.items };

const surface = pocketSurface(
  { screen: byId("screen"), pad: byId("pad"), talk: byId("talk"), form: byId("say"), words: byId("words") },
  log,
  devProfile(POCKET),
  (boxes, call) => report(call === "rebuild" ? "rebuildPageContainer" : "textContainerUpgrade", boxes.map(shown)),
);
void hand(() => document.body);
void mountSimulate(byId("simulate"), surface.store, (sim) => surface.simulate(sim));
void startApp(surface).catch((e) => log(`fatal: ${String(e)}`));
