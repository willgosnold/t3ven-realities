// The Even adapter: the G2 through the Even Hub SDK. Painting, storage and the mic share one
// bridge queue, and every call has a deadline (./bridge.ts).
import { OsEventTypeList, waitForEvenAppBridge } from "@evenrealities/even_hub_sdk";
import { pickStore } from "../../config/session.ts";
import { devProfile } from "../dev.ts";
import { G2, MIC_SETTLE_MS } from "../profile.ts";
import { createStreams, type Painted, type Surface } from "../surface.ts";
import { createBridgeQueue, deadline, micControl, queuedStorage } from "./bridge.ts";
import { route } from "./events.ts";
import { createRenderer } from "./render.ts";

export async function evenSurface(log: (msg: string) => void): Promise<Surface> {
  const bridge = await waitForEvenAppBridge();
  const serial = createBridgeQueue();
  let painted: (p: Painted) => void = () => {};
  const renderer = createRenderer(bridge, log, serial, (p) => painted(p));
  const store = await pickStore(queuedStorage(bridge, serial));
  const streams = createStreams();
  return {
    kind: "glasses",
    profile: devProfile(G2),
    store,
    streams,
    paint: (page, profile) => renderer.paint(page, profile),
    firmware: () => true,
    listen(events) {
      painted = events.painted;
      bridge.onEvenHubEvent((e) => {
        // Also sent when the system menu opens. Exit (5) is sent when it closes, so 5 tears nothing down.
        if ((e.listEvent ?? e.textEvent ?? e.sysEvent)?.eventType === OsEventTypeList.FOREGROUND_ENTER_EVENT) return events.wake("foreground");
        const msg = route(e, renderer.shown, streams, renderer.menus);
        if (msg) events.input(msg);
      });
    },
    mic: micControl(serial, (on) => deadline(bridge.audioControl(on), on ? "mic on" : "mic off"), MIC_SETTLE_MS),
    exit: () => void bridge.shutDownPageContainer(1),
  };
}
