// Ear lab: talk, watch the words appear while you speak, see the final text.
// Tap or hold starts. Tap, release, or two seconds of silence ends. Double tap cancels.
//
//   labs/ear.html                         the glasses mic (audioControl)
//   labs/ear.html?wav=/ear/fixtures/x.wav that WAV in place of the mic, 100 ms frames in real time,
//                                         then silence: the same path as the mic
//   &hints=T-3PO,worktree                 hint phrases (a few defaults otherwise)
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
  | { phase: "final"; text: string; endedBy: "you" | "silence"; ms: number }
  | { phase: "error"; text: string };

const TEXT_ID = 1;
const NAME = "ear-lab";
const FRAME_BYTES = 3200;
const BRIDGE_TIMEOUT_MS = 3000;
const params = new URLSearchParams(location.search);
const wavUrl = params.get("wav");
const hints = params.get("hints")?.split(",") ?? ["T-3PO", "t3ven-realities", "worktree", "Jarvis", "OAuth"];
const earUrl = params.get("ear") ?? (import.meta.env.VITE_EAR_URL as string | undefined);
const secret = import.meta.env.DEV ? (import.meta.env.VITE_EAR_SECRET as string | undefined) : undefined;

/** HUD text is ASCII, and a long utterance keeps only its tail so the page stays under 999 bytes. */
const hud = (s: string) => {
  const a = s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\x20-\x7e\n]/g, "");
  return a.length > 600 ? `...${a.slice(-600)}` : a;
};
const source = wavUrl ? `wav ${wavUrl.split("/").pop()}` : "glasses mic";

function screen(lab: Lab): string {
  switch (lab.phase) {
    case "idle":
      return `EAR LAB\n\nTap or hold to talk.\n\nsource: ${source}`;
    case "listening":
      return `REC  -> ear lab\n${hud(lab.partial) || "..."}`;
    case "finishing":
      return `...  -> ear lab\n${hud(lab.partial)}`;
    case "final":
      return `->  ear lab\n${hud(lab.text) || "(nothing heard)"}\n\n${lab.endedBy === "you" ? `final ${lab.ms} ms after you stopped` : "the ear heard you stop"}`;
    case "error":
      return `x  ear lab\n${hud(lab.text)}\n\nTap to try again.`;
  }
}

const timeout = <T>(p: Promise<T>) => Promise.race([p, new Promise<never>((_, reject) => setTimeout(() => reject(new Error("bridge timeout")), BRIDGE_TIMEOUT_MS))]);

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
      const content = next;
      next = null;
      await timeout(bridge.textContainerUpgrade(new TextContainerUpgrade({ containerID: TEXT_ID, containerName: NAME, content }))).catch((e) => console.log(`[ear-lab] ${e}`));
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
  let stoppedAt = 0;

  function stopAudio() {
    if (feeder) clearInterval(feeder);
    feeder = null;
    if (!wav) void timeout(bridge.audioControl(false)).catch(() => {});
  }

  function talk() {
    session?.cancel();
    const s = transcriber.open({
      hints,
      onPartial: (partial) => {
        if (session === s && (lab.phase === "listening" || lab.phase === "finishing")) show({ ...lab, partial });
      },
      onFinal: (text) => {
        if (session !== s) return;
        const endedBy = lab.phase === "finishing" ? "you" : "silence";
        stopAudio();
        show({ phase: "final", text, endedBy, ms: Math.round(performance.now() - stoppedAt) });
      },
      onError: (e) => {
        if (session !== s) return;
        stopAudio();
        show({ phase: "error", text: e.message });
      },
    });
    session = s;
    show({ phase: "listening", partial: "" });
    if (wav) {
      let at = 0;
      const t0 = performance.now();
      feeder = setInterval(() => {
        // Catch up to real time, so a late timer never slows the audio down.
        while (at <= ((performance.now() - t0) / 1000) * 32000) {
          s.push(at < wav.length ? wav.subarray(at, at + FRAME_BYTES) : new Uint8Array(FRAME_BYTES));
          at += FRAME_BYTES;
        }
      }, 100);
    } else void timeout(bridge.audioControl(true)).catch((e) => show({ phase: "error", text: `mic: ${e}` }));
  }

  function stop() {
    if (!session || lab.phase !== "listening") return;
    stoppedAt = performance.now();
    stopAudio();
    show({ phase: "finishing", partial: lab.partial });
    void session.end().catch(() => {}); // onFinal or onError shows the outcome
  }

  function cancel() {
    if (lab.phase !== "listening" && lab.phase !== "finishing") return;
    session?.cancel();
    session = null;
    stopAudio();
    show({ phase: "idle" });
  }

  bridge.onEvenHubEvent((e: EvenHubEvent) => {
    const pcm = e.audioEvent?.audioPcm;
    if (pcm && lab.phase === "listening") session?.push(pcm instanceof Uint8Array ? pcm : Uint8Array.from(pcm as ArrayLike<number>));
    if (!e.sysEvent) return;
    const type = e.sysEvent.eventType ?? OsEventTypeList.CLICK_EVENT; // a tap on a text page has no eventType
    const talking = lab.phase === "listening";
    if (type === OsEventTypeList.CLICK_EVENT) talking ? stop() : talk();
    else if (type === OsEventTypeList.LONG_PRESS_EVENT && !talking) talk();
    else if (type === OsEventTypeList.LONG_PRESS_RELEASE_EVENT || type === OsEventTypeList.FOREGROUND_EXIT_EVENT) stop();
    else if (type === OsEventTypeList.DOUBLE_CLICK_EVENT) cancel();
  });
  show({ phase: "idle" });
}

void main();
