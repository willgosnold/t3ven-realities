// Menus lab: what a text container that captures events reports on a swipe, and three ways to
// draw a menu's cursor in text. Every raw event is logged to the console.
//
//   bun scripts/sim.ts up --path "/labs/menus.html?mode=fit"
//   modes: fit, overflow, marker, bright, both, recolor
import {
  CreateStartUpPageContainer,
  RebuildPageContainer,
  TextContainerProperty,
  TextContainerUpgrade,
  waitForEvenAppBridge,
} from "@evenrealities/even_hub_sdk";

const mode = new URLSearchParams(location.search).get("mode") ?? "fit";
const ROWS = ["Send \"commit this\"", "Fix the checks", "Open", "Talk", "Snooze", "Settle"];
const LINE_H = 27;
const TOP = 36;
const bridge = await waitForEvenAppBridge();
let calls = 0;

const box = (id: number, name: string, y: number, h: number, content: string, level: number, capture = false) =>
  new TextContainerProperty({
    xPosition: 8, yPosition: y, width: 568, height: h, containerID: id, containerName: name,
    isEventCapture: capture ? 1 : 0, paddingLength: 4, content, textColor: level,
  });

const strip = box(1, "strip", 0, TOP, `menus lab: ${mode}`, 2);

function page(containers: TextContainerProperty[]) {
  return { containerTotalNum: containers.length, textObject: containers };
}

async function show(containers: TextContainerProperty[]) {
  const r = await bridge.createStartUpPageContainer(new CreateStartUpPageContainer(page(containers)));
  if (r !== 0) await bridge.rebuildPageContainer(new RebuildPageContainer(page(containers)));
}

async function upgrade(id: number, name: string, content: string, textColor?: number) {
  calls++;
  await bridge.textContainerUpgrade(new TextContainerUpgrade({ containerID: id, containerName: name, content, ...(textColor === undefined ? {} : { textColor }) }));
}

let at = 0;
const marker = (i: number) => ROWS.map((r, j) => (j === i ? `> ${r}` : `   ${r}`)).join("\n");
/** The dim layer: every row but the selected one, which is a blank line. */
const others = (i: number, mark: boolean) => ROWS.map((r, j) => (j === i ? "" : mark ? `   ${r}` : r)).join("\n");
const selected = (i: number, mark: boolean) => "\n".repeat(i) + (mark ? `> ${ROWS[i]}` : ROWS[i]);
const BODY_H = 288 - TOP;

async function paint() {
  const before = calls;
  if (mode === "marker") await upgrade(2, "body", marker(at));
  if (mode === "bright" || mode === "both") {
    await upgrade(2, "dim", others(at, mode === "both"));
    await upgrade(3, "lit", selected(at, mode === "both"));
  }
  if (mode === "recolor") {
    for (const j of [prev, at]) await upgrade(10 + j, `row${j}`, ROWS[j]!, j === at ? 4 : 1);
  }
  console.log(`[lab] cursor ${at}: ${calls - before} text updates`);
}
let prev = 0;

if (mode === "fit") await show([strip, box(2, "body", TOP, BODY_H, "Five short lines.\nTwo\nThree\nFour\nFive", 4, true)]);
if (mode === "overflow") {
  const long = Array.from({ length: 20 }, (_, i) => `Line ${i + 1} of twenty.`).join("\n");
  await show([strip, box(2, "body", TOP, BODY_H, long, 4, true)]);
}
if (mode === "marker") await show([strip, box(2, "body", TOP, BODY_H, marker(0), 4, true)]);
if (mode === "bright" || mode === "both") {
  const mark = mode === "both";
  await show([strip, box(2, "dim", TOP, BODY_H, others(0, mark), 1, true), box(3, "lit", TOP, BODY_H, selected(0, mark), 4)]);
}
if (mode === "recolor") {
  await show([strip, ...ROWS.map((r, j) => box(10 + j, `row${j}`, TOP + j * LINE_H, LINE_H + 8, r, j === 0 ? 4 : 1, j === 0))]);
}

bridge.onEvenHubEvent((e) => {
  const raw = { list: e.listEvent?.toJson?.(), text: e.textEvent?.toJson?.(), sys: e.sysEvent?.toJson?.() };
  console.log(`[lab] event ${Date.now() % 100000} ${JSON.stringify(raw)}`);
  const type = (e.textEvent ?? e.sysEvent ?? e.listEvent)?.eventType;
  if (type !== 1 && type !== 2) return;
  prev = at;
  at = Math.max(0, Math.min(ROWS.length - 1, at + (type === 2 ? 1 : -1)));
  if (at !== prev && mode !== "fit" && mode !== "overflow") void paint();
});
