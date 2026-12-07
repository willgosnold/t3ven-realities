// Ear lab: hold to talk, words appear while you speak, release shows the final text.
//
//   labs/ear.html                         the glasses mic (audioControl)
//   labs/ear.html?wav=/ear/fixtures/x.wav that WAV in place of the mic, 100 ms frames in real time,
//                                         then silence until release: the same path as the mic
//
// Needs VITE_EAR_URL and VITE_EAR_SECRET in .env.local (bun scripts/ear-env.ts writes them).
import {
  CreateStartUpPageContainer,
  OsEventTypeList,
  RebuildPageContainer,
  TextContainerProperty,
  TextContainerUpgrade,
  waitForEvenAppBridge,
  type EvenHubEvent,
} from "@evenrealities/even_hub_sdk";
import { earTranscriber } from "../../voice/earClient.ts";
import type { TranscriptionSession } from "../../voice/transcriber.ts";
import { wavPcm16 } from "../../voice/wav.ts";

type Lab =
  | { phase: "idle" }
  | { phase: "listening"; partial: string }
  | { phase: "finishing"; partial: string }
  | { phase: "final"; text: string; ms: number }
  | { phase: "error"; text: string };

const TEXT_ID = 1;
const NAME = "ear-lab";
const FRAME_BYTES = 3200;
const params = new URLSearchParams(location.search);
const wavUrl = params.get("wav");
const earUrl = params.get("ear") ?? (import.meta.env.VITE_EAR_URL as string | undefined);
const secret = import.meta.env.VITE_EAR_SECRET as string | undefined;

/** HUD text is ASCII. */
const ascii = (s: string) => s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\x20-\x7e\n]/g, "");
const source = wavUrl ? `wav ${wavUrl.split("/").pop()}` : "glasses mic";

function screen(lab: Lab): string {
  switch (lab.phase) {
    case "idle":
      return `EAR LAB\n\nHold to talk.\n\nsource: ${source}`;
    case "listening":
      return `REC  -> ear lab\n${ascii(lab.partial) || "..."}`;
    case "finishing":
      return `...  -> ear lab\n${ascii(lab.partial)}`;
    case "final":
      return `->  ear lab\n${ascii(lab.text) || "(nothing heard)"}\n\nfinal ${lab.ms} ms after release`;
    case "error":
      return `x  ear lab\n${ascii(lab.text)}\n\nHold to try again.`;
  }
}

async function main() {
  const bridge = await waitForEvenAppBridge();
  const container = (text: string) => ({
    containerTotalNum: 1,
    textObject: [new TextContainerProperty({ xPosition: 0, yPosition: 0, width: 576, height: 288, isEventCapture: 1, containerID: TEXT_ID, containerName: NAME, content: text })],
  });
  const created = await bridge.createStartUpPageContainer(new CreateStartUpPageContainer(container(screen({ phase: "idle" }))));
  if (created !== 0) await bridge.rebuildPageContainer(new RebuildPageContainer(container(screen({ phase: "idle" }))));

  // One upgrade in flight at a time; while it runs only the newest text waits.
  let painting = false;
  let next: string | null = null;
  async function paint(text: string) {
    next = text;
    if (painting) return;
    painting = true;
    while (next !== null) {
      const t = next;
      next = null;
      await bridge.textContainerUpgrade(new TextContainerUpgrade({ containerID: TEXT_ID, containerName: NAME, content: t }));
    }
    painting = false;
  }
  let lab: Lab = { phase: "idle" };
  const show = (l: Lab) => {
    lab = l;
    console.log(`[ear-lab] ${l.phase}: ${JSON.stringify(l)}`);
    void paint(screen(l));
  };

  if (!earUrl || !secret) return show({ phase: "error", text: "No ear. Run: bun scripts/ear-env.ts" });
  const transcriber = earTranscriber({ url: earUrl, secret });
  const wav = wavUrl ? wavPcm16(new Uint8Array(await (await fetch(wavUrl)).arrayBuffer())) : null;

  let session: TranscriptionSession | null = null;
  let feeder: ReturnType<typeof setInterval> | null = null;

  function hold() {
    session?.cancel();
    const s = transcriber.open({
      onPartial: (partial) => {
        if (session === s && (lab.phase === "listening" || lab.phase === "finishing")) show({ ...lab, partial });
      },
      onError: (e) => session === s && show({ phase: "error", text: e.message }),
    });
    session = s;
    show({ phase: "listening", partial: "" });
    if (wav) {
      let at = 0;
      const t0 = performance.now();
      feeder = setInterval(() => {
        // Catch up to real time, so a late timer never slows the audio down.
        while (at <= ((performance.now() - t0) / 1000) * 32000) {
          const frame = at < wav.length ? wav.subarray(at, at + FRAME_BYTES) : new Uint8Array(FRAME_BYTES);
          s.push(frame);
          at += FRAME_BYTES;
        }
      }, 100);
    } else void bridge.audioControl(true);
  }

  async function release() {
    const s = session;
    if (!s || lab.phase !== "listening") return;
    if (feeder) clearInterval(feeder);
    feeder = null;
    if (!wav) void bridge.audioControl(false);
    show({ phase: "finishing", partial: lab.partial });
    const t0 = performance.now();
    try {
      const { text } = await s.end();
      if (session === s) show({ phase: "final", text, ms: Math.round(performance.now() - t0) });
    } catch (e) {
      if (session === s) show({ phase: "error", text: String((e as Error).message) });
    }
  }

  bridge.onEvenHubEvent((e: EvenHubEvent) => {
    const pcm = e.audioEvent?.audioPcm;
    if (pcm && lab.phase === "listening") session?.push(pcm instanceof Uint8Array ? pcm : Uint8Array.from(pcm as ArrayLike<number>));
    const type = e.sysEvent?.eventType;
    if (type === OsEventTypeList.LONG_PRESS_EVENT) hold();
    else if (type === OsEventTypeList.LONG_PRESS_RELEASE_EVENT) void release();
  });
  show({ phase: "idle" });
}

void main();
