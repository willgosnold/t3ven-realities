// The Even adapter: the G2 through the Even Hub SDK. Painting, storage and the mic share one
// bridge queue, and every call has a deadline (./bridge.ts).
import { OsEventTypeList, waitForEvenAppBridge } from "@evenrealities/even_hub_sdk";
import { pickStore } from "../../config/session.ts";
import { devProfile } from "../dev.ts";
import { G2, menusOf } from "../profile.ts";
import { createStreams, type Surface } from "../surface.ts";
import { createBridgeQueue, deadline, queuedStorage } from "./bridge.ts";
import { route } from "./events.ts";
import { createRenderer } from "./render.ts";

export async function evenSurface(log: (msg: string) => void): Promise<Surface> {
  const bridge = await waitForEvenAppBridge();
  const serial = createBridgeQueue();
  const profile = devProfile(G2);
  const renderer = createRenderer(bridge, log, profile, serial);
  const store = await pickStore(queuedStorage(bridge, serial));
  const streams = createStreams();
  return {
    profile,
    store,
    streams,
    paint: (page) => renderer.paint(page),
    listen(events) {
      bridge.onEvenHubEvent((e) => {
        // Also sent when the system menu opens. Exit (5) is sent when it closes, so 5 tears nothing down.
        if ((e.listEvent ?? e.textEvent ?? e.sysEvent)?.eventType === OsEventTypeList.FOREGROUND_ENTER_EVENT) return events.wake("foreground");
        const msg = route(e, renderer.shown, streams, menusOf(profile));
        if (msg) events.input(msg);
      });
    },
    mic: (on) => serial(() => deadline(bridge.audioControl(on), on ? "mic on" : "mic off")),
    exit: () => void bridge.shutDownPageContainer(1),
  };
}
