// Mic toggle lab: the mic opens on load, and each tap turns it off, waits `gap` ms after the off
// returned, and turns it on: straight through the bridge, or with `app=1` through the app's own mic
// port (src/surface/even/bridge.ts). scripts/mic-toggle.ts drives it and counts the simulator's
// captures after each tap (docs/labs/mic-toggle.md).
//
//   labs/mic-toggle.html?gap=30[&app=1]
import { CreateStartUpPageContainer, RebuildPageContainer, TextContainerProperty, waitForEvenAppBridge } from "@evenrealities/even_hub_sdk";
import { createBridgeQueue, micControl } from "../../surface/even/bridge.ts";
import { MIC_SETTLE_MS } from "../../surface/profile.ts";

const params = new URLSearchParams(location.search);
const gap = Number(params.get("gap") ?? "0");
const bridge = await waitForEvenAppBridge();
const mic = params.get("app") === "1" ? micControl(createBridgeQueue(), (on) => bridge.audioControl(on), MIC_SETTLE_MS) : (on: boolean) => bridge.audioControl(on);
const page = (text: string) => ({
  containerTotalNum: 1,
  textObject: [new TextContainerProperty({ xPosition: 0, yPosition: 0, width: 576, height: 288, isEventCapture: 1, containerID: 1, containerName: "mic-toggle", content: text })],
});
const text = `MIC TOGGLE LAB\n\nTap: mic off, ${gap} ms, mic on${params.get("app") === "1" ? ", through the app's mic port" : ""}.`;
const created = await bridge.createStartUpPageContainer(new CreateStartUpPageContainer(page(text)));
if (created !== 0) await bridge.rebuildPageContainer(new RebuildPageContainer(page(text)));
await mic(true);

let busy = false;
bridge.onEvenHubEvent(async (e) => {
  if (e.audioEvent || busy) return;
  busy = true;
  await mic(false);
  if (gap) await new Promise((r) => setTimeout(r, gap));
  await mic(true);
  busy = false;
});
