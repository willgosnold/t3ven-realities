// Demo scenes drawn into a 576x288 frame. Made-up data; pure functions of a tick counter.
import { drawText, fit, LARGE, SMALL, textWidth, type Face } from "./font.ts";
import { newFrame, rect, set, type Frame, type Level } from "./frame.ts";

export type Status = "approval" | "question" | "working" | "failed" | "idle";

export interface DemoThread {
  readonly status: Status;
  readonly title: string;
  readonly ageSec: number;
}

export const FLEET: readonly DemoThread[] = [
  { status: "approval", title: "api: oauth redirect", ageSec: 130 },
  { status: "approval", title: "infra: rotate certs", ageSec: 41 },
  { status: "question", title: "web: which migration", ageSec: 300 },
  { status: "question", title: "docs: tone for intro", ageSec: 610 },
  { status: "working", title: "web: refactor billing", ageSec: 245 },
  { status: "working", title: "api: rate limiter", ageSec: 722 },
  { status: "working", title: "mobile: push tokens", ageSec: 3790 },
  { status: "working", title: "ml: eval harness", ageSec: 38 },
  { status: "failed", title: "ci: flaky e2e suite", ageSec: 1500 },
  { status: "idle", title: "docs: update readme", ageSec: 7200 },
  { status: "idle", title: "web: dark mode polish", ageSec: 86000 },
  { status: "idle", title: "cli: bump deps", ageSec: 172800 },
];

export const REPLY = `HUD: Billing refactor done. 41 tests pass. One open question on proration for annual plans.

I split src/billing/invoice.ts into three modules: lines.ts builds invoice lines from usage records, tax.ts applies regional tax rules, and totals.ts rounds and sums. The old file mixed all three and had grown to 900 lines, which is why the zero-tax bug from last week hid so well.

What changed:
- lines.ts takes UsageRecord[] and returns InvoiceLine[]. It no longer reads the clock; the billing period comes in as an argument, so the tests are deterministic.
- tax.ts has a table of rules keyed by region. The zero-tax case is now an explicit row instead of a missing key, and the EU reverse-charge rule moved here from the controller.
- totals.ts rounds once, at the end, half-even, in minor units. Before this we rounded per line and drifted by a cent on long invoices.

Tests: I added 14 cases for tax.ts (every region, zero tax, reverse charge, exempt customers) and 6 for totals.ts (rounding at .5, large invoices, negative credit lines). The full billing suite passes: 41 tests in 3.2 s.

Open question: annual plans that upgrade mid-year are prorated by day today. Finance asked for proration by month last quarter, but nothing in the code or the tickets says it was agreed. I left it by day. If you want by month, it is a two-line change in lines.ts and one new test.

Not done: the PDF template still reads the old invoice shape through an adapter in pdf/legacy.ts. Removing that adapter is a separate change, because the template is shared with the receipts service.`;

// 12x12 pixel-art status icons; '#' is lit.
const ICONS: Record<Status, string[]> = {
  approval: ["..########..", ".##########.", "#####..#####", "#####..#####", "#####..#####", "#####..#####", "#####..#####", "############", "#####..#####", "#####..#####", ".##########.", "..########.."],
  question: ["..########..", ".#........#.", "#...####...#", "#..##..##..#", "#......##..#", "#.....##...#", "#....##....#", "#....##....#", "#..........#", "#....##....#", ".#........#.", "..########.."],
  working: ["............", ".##.........", ".####.......", ".######.....", ".########...", ".##########.", ".##########.", ".########...", ".######.....", ".####.......", ".##.........", "............"],
  failed: ["............", ".##......##.", ".###....###.", "..###..###..", "...######...", "....####....", "....####....", "...######...", "..###..###..", ".###....###.", ".##......##.", "............"],
  idle: ["", "", "", "", "", "....####....", "....####....", "", "", "", "", ""],
};

const ROW_LEVEL: Record<Status, Level> = { approval: 15, question: 15, working: 11, failed: 9, idle: 5 };

function icon(f: Frame, x: number, y: number, s: Status, level: Level) {
  ICONS[s].forEach((row, dy) => [...row].forEach((c, dx) => c === "#" && set(f, x + dx, y + dy, level)));
}

/** Deterministic activity in 0..1 for a thread at a sample index. */
function activity(seed: number, k: number): number {
  const h = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453;
  const noise = h - Math.floor(h);
  return Math.min(1, 0.25 + 0.6 * noise * (0.6 + 0.4 * Math.sin((k + seed * 5) / 3)));
}

export function formatAge(sec: number): string {
  if (sec < 60) return `${sec}s`;
  if (sec < 3600) return `${Math.floor(sec / 60)}m`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}h${String(Math.floor((sec % 3600) / 60)).padStart(2, "0")}`;
  return `${Math.floor(sec / 86400)}d`;
}

/** Twelve threads, one 24 px row each. Static parts (icon, title) sit in the left tiles,
 *  the parts that change every tick (sparkline, age) in the right tiles. */
export function fleet(tick: number): Frame {
  const f = newFrame();
  const BARS = 26;
  FLEET.forEach((t, i) => {
    const y = i * 24;
    const level = ROW_LEVEL[t.status];
    icon(f, 4, y + 6, t.status, level);
    drawText(f, 22, y + 5, t.title.slice(0, 22), level, LARGE);
    const live = t.status === "working";
    const now = live ? tick : 0;
    for (let b = 0; b < BARS; b++) {
      const v = t.status === "idle" ? 0.08 : activity(i + 1, now + b) * (live || b < BARS - 6 ? 1 : 0.1);
      const h = Math.max(1, Math.round(v * 18));
      const barLevel = live ? 3 + Math.round((10 * b) / (BARS - 1)) : 3;
      rect(f, 292 + b * 8, y + 21 - h, 6, h, barLevel);
    }
    const age = formatAge(t.ageSec + (live || t.status === "approval" || t.status === "question" ? tick : 0));
    drawText(f, 572 - textWidth(age, LARGE), y + 5, age, level, LARGE);
  });
  return f;
}

export function reading(face: Face, scroll = 0): { frame: Frame; cols: number; rows: number; chars: number } {
  const f = newFrame();
  const m = 2;
  const all = fit(REPLY, 576 - 2 * m, 1e9, face).lines;
  const rows = Math.floor((288 - m) / face.lineH);
  const lines = scroll ? Array.from({ length: Math.min(rows, all.length) }, (_, r) => all[(scroll + r) % all.length]!) : all.slice(0, rows);
  lines.forEach((line, r) => drawText(f, m, m + r * face.lineH, line, line.startsWith("HUD:") ? 15 : 12, face));
  return { frame: f, cols: Math.floor((576 - 2 * m) / face.cellW), rows, chars: lines.reduce((n, l) => n + l.length, 0) };
}

/** The modest version: a 32 px strip on top of a stock list. Glyph counts left, fleet pulse right. */
export const STRIP_H = 32;
export function strip(tick: number): Frame {
  const f = newFrame();
  const counts: [Status, number][] = (["approval", "question", "working", "failed"] as const).map((s) => [s, FLEET.filter((t) => t.status === s).length]);
  let x = 4;
  for (const [s, n] of counts) {
    icon(f, x, 10, s, ROW_LEVEL[s]);
    x = drawText(f, x + 16, 9, String(n), 15, LARGE) + 14;
  }
  const BARS = 30;
  for (let b = 0; b < BARS; b++) {
    const v = FLEET.reduce((sum, t, i) => sum + (t.status === "working" ? activity(i + 1, tick + b) : 0), 0) / 4;
    const h = Math.max(1, Math.round(v * 22));
    rect(f, 292 + b * 7, 27 - h, 5, h, 3 + Math.round((12 * b) / (BARS - 1)));
  }
  drawText(f, 572 - textWidth("live", SMALL), 4, "live", 9, SMALL);
  rect(f, 0, STRIP_H - 1, 576, 1, 4);
  return f;
}

export interface BenchView {
  readonly n: number;
  readonly tileMed: number | null;
  readonly frameMed: number | null;
  readonly textMed: number | null;
  readonly estMed: number | null;
  readonly fails: number;
}

const ms = (v: number | null) => (v === null ? "--" : `${Math.round(v)}ms`);

/** Dense text that scrolls one line per frame, so every tile changes, with the live numbers on top. */
export function bench(tick: number, s: BenchView): Frame {
  const f = reading(SMALL, tick).frame;
  const lines = [`TILE  ${ms(s.tileMed)}`, `FRAME ${ms(s.frameMed)}`, `TEXT  ${ms(s.textMed)}`, `EST   ${ms(s.estMed)}`, `n=${s.n} fail=${s.fails}`];
  const w = 14 * LARGE.cellW + 12;
  const h = lines.length * LARGE.lineH + 10;
  const x = 576 - w - 6;
  const y = 288 - h - 6;
  rect(f, x - 2, y - 2, w + 4, h + 4, 15);
  rect(f, x, y, w, h, 0);
  lines.forEach((l, i) => drawText(f, x + 6, y + 6 + i * LARGE.lineH, l, 15, LARGE));
  return f;
}
