import { describe, expect, test } from "bun:test";
import {
  AudioEvent,
  IMU_Report_Data,
  List_ItemEvent,
  OsEventTypeList,
  Sys_ItemEvent,
  Text_ItemEvent,
} from "@evenrealities/even_hub_sdk";
import type { Page } from "../../hud/page.ts";
import { createStreams, type Imu } from "../surface.ts";
import { route } from "./events.ts";

const shown: Page = {
  body: {
    kind: "menu",
    items: [
      { label: "a", target: { kind: "thread", threadId: "a" } },
      { label: "b", target: { kind: "thread", threadId: "b" } },
    ],
  },
};
const streams = createStreams();
const sys = (eventType: OsEventTypeList | undefined, eventSource?: number) => ({ sysEvent: new Sys_ItemEvent({ eventType, eventSource }) });

describe("route", () => {
  test("a list tap carries the target of the row on the shown page; a missing index is row 0", () => {
    expect(route({ listEvent: new List_ItemEvent({ currentSelectItemIndex: 1 }) }, shown, streams, "list")).toEqual({
      type: "tap",
      target: { kind: "thread", threadId: "b" },
    });
    expect(route({ listEvent: new List_ItemEvent({}) }, shown, streams, "list")).toEqual({ type: "tap", target: { kind: "thread", threadId: "a" } });
  });

  test("a tap on a text page has no target and says where it came from", () => {
    expect(route(sys(undefined, 2), { body: { kind: "text", text: "" } }, streams, "list")).toEqual({ type: "tap", target: null, source: "ring" });
  });

  test("double, hold and release map with their source", () => {
    expect(route(sys(OsEventTypeList.DOUBLE_CLICK_EVENT, 1), shown, streams, "list")).toEqual({ type: "double", source: "right" });
    expect(route(sys(OsEventTypeList.LONG_PRESS_EVENT, 3), shown, streams, "list")).toEqual({ type: "hold.start", source: "left" });
    expect(route(sys(OsEventTypeList.LONG_PRESS_RELEASE_EVENT, 3), shown, streams, "list")).toEqual({ type: "hold.end", source: "left" });
    expect(route({ listEvent: new List_ItemEvent({ eventType: OsEventTypeList.DOUBLE_CLICK_EVENT }) }, shown, streams, "list")).toEqual({ type: "double" });
  });

  test("a tap on a text menu carries the target of the row under its cursor; on a list it needs the list's event", () => {
    const menu: Page = { body: { kind: "menu", cursor: 1, items: shown.body.kind === "menu" ? shown.body.items : [] } };
    expect(route(sys(undefined, 2), menu, streams, "text")).toEqual({ type: "tap", target: { kind: "thread", threadId: "b" }, source: "ring" });
    expect(route(sys(undefined, 2), menu, streams, "list")).toEqual({ type: "tap", target: null, source: "ring" });
  });

  test("text scroll boundaries become scroll with an edge", () => {
    const text = (eventType: OsEventTypeList) => ({ textEvent: new Text_ItemEvent({ eventType }) });
    expect(route(text(OsEventTypeList.SCROLL_TOP_EVENT), shown, streams, "list")).toEqual({ type: "scroll", edge: "top" });
    expect(route(text(OsEventTypeList.SCROLL_BOTTOM_EVENT), shown, streams, "list")).toEqual({ type: "scroll", edge: "bottom" });
  });

  test("audio frames and IMU samples go to their ports, not the loop", () => {
    const frames: Uint8Array[] = [];
    const samples: Imu[] = [];
    const s = createStreams();
    s.audio.subscribe((f) => frames.push(f));
    const stop = s.imu.subscribe((v) => samples.push(v));
    const pcm = new Uint8Array([1, 2, 3, 4]);
    expect(route({ audioEvent: new AudioEvent({ audioPcm: pcm }) }, shown, s, "list")).toBeNull();
    const imu = { sysEvent: new Sys_ItemEvent({ eventType: OsEventTypeList.IMU_DATA_REPORT, imuData: new IMU_Report_Data({ x: 1, y: 2, z: 3 }) }) };
    expect(route(imu, shown, s, "list")).toBeNull();
    stop();
    route(imu, shown, s, "list");
    expect(frames).toEqual([pcm]);
    expect(samples).toEqual([{ x: 1, y: 2, z: 3 }]);
  });
});

