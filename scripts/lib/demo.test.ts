import { describe, expect, test } from "bun:test";
import { cut, OPTICS, place, posterAt, shot } from "./demo.ts";
import type { Film } from "./journey.ts";

const film = (over: Partial<Film> = {}): Film => ({
  fps: 30,
  frames: [{ ms: 0, file: "now.png" }, { ms: 10_000, file: "card.png" }, { ms: 11_700, file: "menu.png" }, { ms: 12_300, file: "cursor.png" }, { ms: 12_950, file: "started.png" }],
  gestures: [{ ms: 11_690, action: "click" }, { ms: 12_290, action: "up" }, { ms: 12_900, action: "click" }],
  marks: [{ ms: 10_000, name: "card" }],
  ms: 20_000,
  ...over,
});

describe("cut", () => {
  const c = cut(film(), { anchor: "card", lead: 1, seconds: 5, fps: 30 });

  test("starts the lead before the mark and holds each frame until the next is taken", () => {
    expect(c.startMs).toBe(9_000);
    expect(c.frames).toHaveLength(150);
    expect(c.frames[29]).toBe("now.png");
    expect(c.frames[30]).toBe("card.png");
    expect(c.frames[81]).toBe("menu.png");
    expect(c.frames.at(-1)).toBe("started.png");
  });

  test("captions each gesture as it happens, until the next one", () => {
    expect(c.captions.map((x) => x.text)).toEqual(["tap", "swipe", "tap"]);
    expect(c.captions[0]!.from).toBeCloseTo(2.69);
    expect(c.captions[0]!.to).toBeCloseTo(3.29);
    expect(c.captions[2]!.to).toBeCloseTo(4.7);
  });

  test("refuses a clip the film does not cover", () => {
    expect(() => cut(film({ ms: 12_000 }), { anchor: "card", lead: 1, seconds: 5, fps: 30 })).toThrow(/ends/);
    expect(() => cut(film({ frames: [{ ms: 9_500, file: "x.png" }] }), { anchor: "card", lead: 1, seconds: 5, fps: 30 })).toThrow(/too late/);
    expect(() => cut(film(), { anchor: "wake", lead: 1, seconds: 5, fps: 30 })).toThrow(/no mark/);
  });

  test("refuses a story whose gestures run past the clip", () => {
    expect(() => cut(film(), { anchor: "card", lead: 1, seconds: 3.5, fps: 30 })).toThrow(/tap at 3\.90 s/);
  });
});

describe("place", () => {
  test("the canvas covers the same angle on the camera as on the lens", () => {
    const p = place({ w: 1008, h: 1344 });
    // 82 deg across 1680 px against 27.5 deg across a 729 px panel: about 0.65 px per display px.
    expect(p.scale).toBeCloseTo(0.648, 3);
    expect([p.w, p.h]).toEqual([373, 187]);
    expect(Math.abs(p.x + p.w / 2 - 504)).toBeLessThanOrEqual(1);
    expect(p.y + p.h).toBeLessThan(1344 / 2);
  });

  test("with no elevation the canvas centres on the view; a wider camera makes it smaller", () => {
    const level = place({ w: 1000, h: 1000 }, { ...OPTICS, elevationDeg: 0 });
    expect(Math.abs(level.y + level.h / 2 - 500)).toBeLessThanOrEqual(1);
    expect(place({ w: 1000, h: 1000 }, { ...OPTICS, cameraDiagDeg: 100 }).w).toBeLessThan(level.w);
  });
});

describe("shot", () => {
  const view = { w: 1008, h: 1344 };

  test("zoom 1 is the true-size frame: the whole scene, the canvas where place() puts it", () => {
    const s = shot(view, 1);
    expect(s.scaled).toEqual(view);
    expect(s.crop).toEqual({ x: 0, y: 0, w: 1008, h: 1344 });
    expect(s.canvas).toEqual({ x: 318, y: 460, w: 373, h: 187 });
  });

  test("fit draws the canvas at the glasses' own 576x288, still where it sat at zoom 1", () => {
    const s = shot(view, "fit");
    expect(s.zoom).toBeCloseTo(1.543, 2);
    expect([s.canvas.w, s.canvas.h]).toEqual([576, 288]);
    const one = shot(view, 1).canvas;
    expect(Math.abs(s.canvas.x + s.canvas.w / 2 - (one.x + one.w / 2))).toBeLessThanOrEqual(1);
    expect(Math.abs(s.canvas.y + s.canvas.h / 2 - (one.y + one.h / 2))).toBeLessThanOrEqual(1);
  });

  test("the crop never leaves the scene, so no bars show; a canvas centred off the frame pins it to the edge", () => {
    for (const elevationDeg of [-20, 0, 7, 30, 40]) {
      for (const z of [1, 1.5, 2, 4]) {
        const s = shot(view, z, { ...OPTICS, elevationDeg });
        expect(s.crop.x).toBeGreaterThanOrEqual(0);
        expect(s.crop.y).toBeGreaterThanOrEqual(0);
        expect(s.crop.x + s.crop.w).toBeLessThanOrEqual(s.scaled.w);
        expect(s.crop.y + s.crop.h).toBeLessThanOrEqual(s.scaled.h);
      }
    }
    // At 40 deg the canvas's centre is above the frame: the crop stops at the top.
    expect(shot(view, 2, { ...OPTICS, elevationDeg: 40 }).crop.y).toBe(0);
  });

  test("refuses a zoom under 1", () => {
    expect(() => shot(view, 0.8)).toThrow(/under 1/);
  });
});

describe("posterAt", () => {
  test("the cursor settled on the suggestion, before the tap that sends it", () => {
    const c = cut(film(), { anchor: "card", lead: 1, seconds: 5, fps: 30 });
    expect(posterAt(c, 5)).toBeCloseTo(3.79);
    expect(posterAt({ ...c, captions: [] }, 5)).toBe(2.5);
  });
});
