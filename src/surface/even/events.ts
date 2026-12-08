// Glasses events in. Gestures become Msgs; mic frames bypass the loop through a port.
import { EventSourceType, OsEventTypeList, type EvenHubEvent } from "@evenrealities/even_hub_sdk";
import { targetAt, type Page } from "../../hud/page.ts";
import type { Msg, Source } from "../../hud/state.ts";
import type { Menus } from "../profile.ts";
import type { Streams } from "../surface.ts";

const SOURCES: Partial<Record<number, Source>> = {
  [EventSourceType.TOUCH_EVENT_FROM_GLASSES_R]: "right",
  [EventSourceType.TOUCH_EVENT_FROM_RING]: "ring",
  [EventSourceType.TOUCH_EVENT_FROM_GLASSES_L]: "left",
};

/**
 * Sends audio frames to their port and returns the gesture as a Msg, if any. Anything else, IMU
 * frames included, is dropped. A tap on a menu carries the target of its row on `shown`, the page
 * on the glasses when it happened, painted as `menus`: the list's highlighted row, or the row
 * under a text menu's cursor.
 */
export function route(e: EvenHubEvent, shown: Page | null, streams: Streams, menus: Menus): Msg | null {
  if (e.audioEvent) {
    streams.audio.emit(e.audioEvent.audioPcm);
    return null;
  }
  const ev = e.listEvent ?? e.textEvent ?? e.sysEvent;
  if (!ev) return null;
  const type = ev.eventType ?? OsEventTypeList.CLICK_EVENT;
  const source = SOURCES[e.sysEvent?.eventSource ?? -1];
  const from = source ? { source } : {};
  switch (type) {
    case OsEventTypeList.CLICK_EVENT: {
      const target = shown ? targetAt(shown, menus, e.listEvent ? (e.listEvent.currentSelectItemIndex ?? 0) : null) : null;
      return { type: "tap", target, ...from };
    }
    case OsEventTypeList.DOUBLE_CLICK_EVENT:
      return { type: "double", ...from };
    case OsEventTypeList.LONG_PRESS_EVENT:
      return { type: "hold.start", ...from };
    case OsEventTypeList.LONG_PRESS_RELEASE_EVENT:
      return { type: "hold.end", ...from };
    case OsEventTypeList.SCROLL_TOP_EVENT:
      return { type: "scroll", edge: "top", ...from };
    case OsEventTypeList.SCROLL_BOTTOM_EVENT:
      return { type: "scroll", edge: "bottom", ...from };
    default:
      return null;
  }
}
