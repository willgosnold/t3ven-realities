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
import { allowed, route } from "./events.ts";
import { G2, gesturesOf, withHardware } from "../profile.ts";
import type { Msg } from "../../hud/state.ts";

const shown: Page = {
  body: {
    kind: "list",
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
    expect(route({ listEvent: new List_ItemEvent({ currentSelectItemIndex: 1 }) }, shown, streams)).toEqual({
      type: "tap",
      target: { kind: "thread", threadId: "b" },
    });
    expect(route({ listEvent: new List_ItemEvent({}) }, shown, streams)).toEqual({ type: "tap", target: { kind: "thread", threadId: "a" } });
  });

  test("a tap on a text page has no target and says where it came from", () => {
    expect(route(sys(undefined, 2), { body: { kind: "text", text: "" } }, streams)).toEqual({ type: "tap", target: null, source: "ring" });
  });

  test("double, hold and release map with their source", () => {
    expect(route(sys(OsEventTypeList.DOUBLE_CLICK_EVENT, 1), shown, streams)).toEqual({ type: "double", source: "right" });
    expect(route(sys(OsEventTypeList.LONG_PRESS_EVENT, 3), shown, streams)).toEqual({ type: "hold.start", source: "left" });
    expect(route(sys(OsEventTypeList.LONG_PRESS_RELEASE_EVENT, 3), shown, streams)).toEqual({ type: "hold.end", source: "left" });
    expect(route({ listEvent: new List_ItemEvent({ eventType: OsEventTypeList.DOUBLE_CLICK_EVENT }) }, shown, streams)).toEqual({ type: "double" });
  });

  test("text scroll boundaries become scroll with an edge", () => {
    const text = (eventType: OsEventTypeList) => ({ textEvent: new Text_ItemEvent({ eventType }) });
    expect(route(text(OsEventTypeList.SCROLL_TOP_EVENT), shown, streams)).toEqual({ type: "scroll", edge: "top" });
    expect(route(text(OsEventTypeList.SCROLL_BOTTOM_EVENT), shown, streams)).toEqual({ type: "scroll", edge: "bottom" });
  });

  test("audio frames and IMU samples go to their ports, not the loop", () => {
    const frames: Uint8Array[] = [];
    const samples: Imu[] = [];
    const s = createStreams();
    s.audio.subscribe((f) => frames.push(f));
    const stop = s.imu.subscribe((v) => samples.push(v));
    const pcm = new Uint8Array([1, 2, 3, 4]);
    expect(route({ audioEvent: new AudioEvent({ audioPcm: pcm }) }, shown, s)).toBeNull();
    const imu = { sysEvent: new Sys_ItemEvent({ eventType: OsEventTypeList.IMU_DATA_REPORT, imuData: new IMU_Report_Data({ x: 1, y: 2, z: 3 }) }) };
    expect(route(imu, shown, s)).toBeNull();
    stop();
    route(imu, shown, s);
    expect(frames).toEqual([pcm]);
    expect(samples).toEqual([{ x: 1, y: 2, z: 3 }]);
  });
});

test("with the hold answer off, holds never reach the app and every other gesture still does", () => {
  const on = withHardware(G2, { ...G2.hardware, hold: true });
  const off = withHardware(G2, { ...G2.hardware, hold: false });
  for (const msg of [{ type: "hold.start" }, { type: "hold.end" }] as Msg[]) {
    expect(allowed(msg, gesturesOf(on))).toBe(true);
    expect(allowed(msg, gesturesOf(off))).toBe(false);
  }
  for (const msg of [{ type: "tap", target: null }, { type: "double" }, { type: "scroll", edge: "bottom" }] as Msg[]) expect(allowed(msg, gesturesOf(off))).toBe(true);
});
