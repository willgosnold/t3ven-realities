// What pocket has on screen, kept the way the G2 firmware keeps it: the containers `layout` made,
// and the highlighted row of the list. A rebuild puts the highlight back on the first row; a text
// update leaves it. A menu painted as text has no highlight: the page carries its cursor. Pure.
import { layout, patch, targetAt, type Container, type Page } from "../../hud/page.ts";
import type { Msg } from "../../hud/state.ts";
import { menusOf, type Gesture, type Menus, type Profile } from "../profile.ts";
import type { PadGesture } from "./pad.ts";

export interface Shown {
  page: Page;
  boxes: Container[];
  /** The highlighted row of the list that captures input. 0 when there is none. */
  selected: number;
  /** How menus paint. */
  menus: Menus;
}

export function show(prev: Shown | null, page: Page, profile: Profile): Shown {
  const boxes = layout(page, profile);
  const kept = prev && patch(prev.boxes, boxes).kind !== "rebuild" ? prev.selected : 0;
  return { page, boxes, selected: kept, menus: menusOf(profile) };
}

/** The list that takes input, as the glasses would route a tap or a scroll to it. */
export const captureList = (shown: Shown) => {
  const box = shown.boxes.find((b) => b.capture);
  return box?.kind === "list" ? box : null;
};

const GESTURE: Record<PadGesture, Gesture> = {
  double: "double",
  "hold.end": "hold",
  "hold.start": "hold",
  next: "scroll",
  previous: "scroll",
  tap: "tap",
};

/**
 * What a gesture does. On a list, a scroll moves the highlight and the loop never hears of it,
 * and a tap carries the highlighted row's target. Elsewhere a scroll is a Msg, and a tap on a text
 * menu carries the target of the row under its cursor. A gesture the profile lacks does nothing.
 */
export function press(shown: Shown | null, g: PadGesture, gestures: readonly Gesture[]): { shown: Shown | null; msg: Msg | null } {
  if (!gestures.includes(GESTURE[g])) return { shown, msg: null };
  const list = shown && captureList(shown);
  switch (g) {
    case "tap":
      return { shown, msg: { type: "tap", target: shown ? targetAt(shown.page, shown.menus, list ? shown.selected : null) : null } };
    case "next":
    case "previous": {
      if (!shown || !list) return { shown, msg: { type: "scroll", edge: g === "next" ? "bottom" : "top" } };
      const selected = Math.max(0, Math.min(list.items.length - 1, shown.selected + (g === "next" ? 1 : -1)));
      return { shown: { ...shown, selected }, msg: null };
    }
    case "double":
      return { shown, msg: { type: "double" } };
    case "hold.start":
    case "hold.end":
      return { shown, msg: { type: g } };
  }
}
