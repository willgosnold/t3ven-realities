// Pocket's page: the HUD on any browser, on the pocket surface. Settings and pairing are the phone
// page, in a sheet over the HUD.
import "./surface/pocket/pocket.css";
import { log, startApp } from "./app/start.ts";
import { pocketSurface } from "./surface/pocket/index.ts";
import { mountSimulate } from "./surface/pocket/panel.ts";

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const sheet = byId("settings");
const setSheet = (open: boolean) => {
  sheet.hidden = !open;
  document.body.classList.toggle("sheet-open", open);
};
byId("open-settings").addEventListener("pointerdown", (e) => e.stopPropagation());
byId("open-settings").addEventListener("click", () => setSheet(true));
byId("close-settings").addEventListener("click", () => setSheet(false));

const surface = pocketSurface(
  { screen: byId("screen"), pad: byId("pad"), talk: byId("talk"), form: byId("say"), words: byId("words") },
  log,
);
void mountSimulate(byId("simulate"), surface.store, (sim) => surface.simulate(sim));
void startApp(surface).catch((e) => log(`fatal: ${String(e)}`));
