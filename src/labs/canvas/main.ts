// Canvas lab shell: one serial loop owns every bridge call. It rebuilds the page when the mode
// changes, renders the mode's scene, and pushes only the tiles whose pixels changed.
import {
  CreateStartUpPageContainer,
  ImageContainerProperty,
  ImageRawDataUpdate,
  ImageRawDataUpdateResult,
  ListContainerProperty,
  ListItemContainerProperty,
  OsEventTypeList,
  RebuildPageContainer,
  TextContainerProperty,
  TextContainerUpgrade,
  waitForEvenAppBridge,
  type EvenAppBridge,
  type EvenHubEvent,
} from "@evenrealities/even_hub_sdk";
import { fit, LARGE, SMALL } from "./font.ts";
import { changedTiles, crop, estimateMs, lz4Size, pack4, QUADRANTS, toGrey, type Frame, type Tile } from "./frame.ts";
import { bench, fleet, FLEET, formatAge, reading, REPLY, strip, STRIP_H, type BenchView } from "./scenes.ts";

const MODES = ["fleet", "read-stock", "read-small", "read-large", "hybrid", "bench"] as const;
type Mode = (typeof MODES)[number];
type Format = "png" | "gray8";

const TICK_MS: Record<Mode, number> = { fleet: 1000, "read-stock": Infinity, "read-small": Infinity, "read-large": Infinity, hybrid: 1000, bench: 250 };
const CAPTURE_ID = 1;
const STRIP_TILES: readonly Tile[] = [
  { id: 21, name: "strip-l", x: 0, y: 0, w: 288, h: STRIP_H },
  { id: 22, name: "strip-r", x: 288, y: 0, w: 288, h: STRIP_H },
];

const tilesOf = (m: Mode): readonly Tile[] => (m === "read-stock" ? [] : m === "hybrid" ? STRIP_TILES : QUADRANTS);

interface Sample {
  mode: Mode;
  tile: string;
  ms: number;
  encodeMs: number;
  bytes: number;
  lz4: number;
  est: number;
  ok: boolean;
}

const params = new URLSearchParams(location.search);
let format: Format = params.get("format") === "gray8" ? "gray8" : "png";
let want: Mode = MODES.includes(params.get("mode") as Mode) ? (params.get("mode") as Mode) : "fleet";
let wake = () => {};
const samples: Sample[] = [];
const frameTimes: number[] = [];
const textTimes: number[] = [];
let skipped = 0;

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
};
const recent = <T>(xs: T[], n = 40) => xs.slice(-n);

function page(m: Mode) {
  const capture = (content: string, z: number) =>
    new TextContainerProperty({ xPosition: 0, yPosition: 0, width: 576, height: 288, containerID: CAPTURE_ID, containerName: "capture", content, isEventCapture: 1, zOrderIndex: z });
  const images = (tiles: readonly Tile[], z0: number) =>
    tiles.map((t, i) => new ImageContainerProperty({ xPosition: t.x, yPosition: t.y, width: t.w, height: t.h, containerID: t.id, containerName: t.name, zOrderIndex: z0 + i }));
  if (m === "read-stock") return { containerTotalNum: 1, textObject: [capture(REPLY.slice(0, 999), 1)] };
  if (m === "hybrid") {
    const list = new ListContainerProperty({
      xPosition: 0, yPosition: STRIP_H, width: 576, height: 288 - STRIP_H, containerID: 2, containerName: "fleet-list", isEventCapture: 1, zOrderIndex: 1,
      itemContainer: new ListItemContainerProperty({ itemCount: FLEET.length, itemName: FLEET.map((t) => `${glyph[t.status]} ${t.title}   ${formatAge(t.ageSec)}`), isItemSelectBorderEn: 1 }),
    });
    return { containerTotalNum: 3, listObject: [list], imageObject: images(STRIP_TILES, 2) };
  }
  return { containerTotalNum: 5, textObject: [capture(" ", 1)], imageObject: images(QUADRANTS, 2) };
}
const glyph = { approval: "!", question: "?", working: ">", failed: "x", idle: " " } as const;

function scene(m: Mode, tick: number): Frame | null {
  switch (m) {
    case "fleet": return fleet(tick);
    case "read-small": return reading(SMALL).frame;
    case "read-large": return reading(LARGE).frame;
    case "hybrid": return strip(tick);
    case "bench": return bench(tick, benchView());
    case "read-stock": return null;
  }
}

function benchView(): BenchView {
  const b = recent(samples.filter((s) => s.mode === "bench"));
  return {
    n: b.length,
    tileMed: median(b.map((s) => s.ms)),
    frameMed: median(recent(frameTimes, 10)),
    textMed: median(recent(textTimes, 10)),
    estMed: median(b.map((s) => s.est)),
    fails: samples.filter((s) => !s.ok).length,
  };
}

const canvas = document.createElement("canvas");
const ctx = canvas.getContext("2d")!;
async function encode(levels: Uint8Array, t: Tile): Promise<number[]> {
  if (format === "gray8") return Array.from(levels, toGrey);
  canvas.width = t.w;
  canvas.height = t.h;
  const img = ctx.createImageData(t.w, t.h);
  levels.forEach((l, i) => img.data.set([toGrey(l), toGrey(l), toGrey(l), 255], i * 4));
  ctx.putImageData(img, 0, 0);
  const blob = await new Promise<Blob>((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error("toBlob failed"))), "image/png"));
  return Array.from(new Uint8Array(await blob.arrayBuffer()));
}

async function run(bridge: EvenAppBridge) {
  let shownMode: Mode | null = null as Mode | null;
  let shown: (Uint8Array | null)[] = [];
  let tick = 0;
  for (;;) {
    if (want !== shownMode) {
      const m = want;
      const container = page(m);
      if (shownMode === null) {
        const r = await bridge.createStartUpPageContainer(new CreateStartUpPageContainer(container));
        if (r !== 0) await bridge.rebuildPageContainer(new RebuildPageContainer(container));
      } else await bridge.rebuildPageContainer(new RebuildPageContainer(container));
      shownMode = m;
      shown = tilesOf(m).map(() => null);
      tick = 0;
      paintPhone();
    }
    const m: Mode = shownMode;
    const f = scene(m, tick);
    if (f) {
      const tiles = tilesOf(m);
      const crops = tiles.map((t) => crop(f, t));
      const dirty = changedTiles(shown, crops);
      skipped += tiles.length - dirty.length;
      const frameStart = performance.now();
      for (const i of dirty) {
        if (want !== m) break;
        const t = tiles[i]!;
        const levels = crops[i]!;
        const e0 = performance.now();
        const imageData = await encode(levels, t);
        const t0 = performance.now();
        const res = ImageRawDataUpdateResult.normalize(await bridge.updateImageRawData(new ImageRawDataUpdate({ containerID: t.id, containerName: t.name, imageData })));
        const ok = ImageRawDataUpdateResult.isSuccess(res);
        const sample = { mode: m, tile: t.name, ms: performance.now() - t0, encodeMs: t0 - e0, bytes: imageData.length, lz4: lz4Size(pack4(levels)), est: estimateMs(levels), ok };
        samples.push(sample);
        console.log(`[canvas] ${m} ${t.name} ${res} ${sample.ms.toFixed(1)}ms enc=${sample.encodeMs.toFixed(1)}ms bytes=${sample.bytes} lz4=${sample.lz4} est=${sample.est}ms`);
        shown[i] = ok ? levels : null;
      }
      if (dirty.length === tiles.length && want === m) frameTimes.push(performance.now() - frameStart);
      if (m === "bench" && want === m) {
        const t0 = performance.now();
        await bridge.textContainerUpgrade(new TextContainerUpgrade({ containerID: CAPTURE_ID, containerName: "capture", content: tick % 2 ? " " : "  " }));
        textTimes.push(performance.now() - t0);
      }
      paintPhone();
    }
    if (want !== m) continue;
    await new Promise<void>((resolve) => {
      wake = resolve;
      if (Number.isFinite(TICK_MS[m])) setTimeout(resolve, TICK_MS[m]);
    });
    tick++;
  }
}

function go(m: Mode) {
  want = m;
  wake();
  paintPhone();
}
const step = (d: number) => go(MODES[(MODES.indexOf(want) + d + MODES.length) % MODES.length]!);

function onEvent(e: EvenHubEvent) {
  const ev = e.listEvent ?? e.sysEvent ?? e.textEvent;
  if (!ev) return;
  const t = ev.eventType ?? OsEventTypeList.CLICK_EVENT;
  if (t === OsEventTypeList.CLICK_EVENT) step(1);
  else if (t === OsEventTypeList.DOUBLE_CLICK_EVENT) step(-1);
}

function paintPhone() {
  const el = document.getElementById("app");
  if (!el) return;
  const rows = MODES.filter((m) => m !== "read-stock").map((m) => {
    const s = recent(samples.filter((x) => x.mode === m));
    const avg = (k: keyof Sample) => (s.length ? Math.round(s.reduce((n, x) => n + (x[k] as number), 0) / s.length) : "-");
    return `<tr><td>${m}</td><td>${s.length}</td><td>${median(s.map((x) => x.ms))?.toFixed(0) ?? "-"}</td><td>${avg("encodeMs")}</td><td>${avg("bytes")}</td><td>${avg("lz4")}</td><td>${avg("est")}</td></tr>`;
  });
  const small = fit(REPLY, 572, 286, SMALL);
  const large = fit(REPLY, 572, 286, LARGE);
  const v = benchView();
  el.innerHTML = `
    <p>Mode <b>${want}</b>. Format <b>${format}</b>. Tap next, double tap back.</p>
    <p>${MODES.map((m) => `<button data-mode="${m}">${m}</button>`).join(" ")}
       <button data-format>${format === "png" ? "send gray8" : "send png"}</button></p>
    <p class="big">tile ${v.tileMed?.toFixed(0) ?? "--"} ms, frame ${median(recent(frameTimes, 10))?.toFixed(0) ?? "--"} ms, text ${v.textMed?.toFixed(0) ?? "--"} ms, est ${v.estMed ?? "--"} ms</p>
    <table><tr><th>mode</th><th>n</th><th>med ms</th><th>enc ms</th><th>bytes</th><th>lz4 4bpp</th><th>est ms</th></tr>${rows.join("")}</table>
    <p>Skipped unchanged tiles: ${skipped}. Failed sends: ${v.fails}.</p>
    <p>Reading: small ${small.cols}x${small.rows} cells, ${small.chars} chars on screen. Large ${large.cols}x${large.rows}, ${large.chars} chars.</p>`;
  el.querySelectorAll<HTMLButtonElement>("button[data-mode]").forEach((b) => (b.onclick = () => go(b.dataset.mode as Mode)));
  el.querySelector<HTMLButtonElement>("button[data-format]")!.onclick = () => {
    format = format === "png" ? "gray8" : "png";
    go(want);
  };
}

async function main() {
  paintPhone();
  const bridge = await waitForEvenAppBridge();
  bridge.onEvenHubEvent(onEvent);
  await run(bridge);
}

void main().catch((e) => {
  console.error(`[canvas] fatal: ${String(e)}`);
  const el = document.getElementById("app");
  if (el) el.textContent = `fatal: ${String(e)}`;
});
