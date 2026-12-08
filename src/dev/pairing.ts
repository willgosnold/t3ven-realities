// Dev harness for pairing: the real phone page and real storage, with the glasses showing what the
// app would show before and after pairing. Not part of the app build.
//
//   /dev/pairing.html                    real flow; pairs with whatever the form gets
//   /dev/pairing.html#pair=<link>        fills the form with a pairing link and submits it
//   /dev/pairing.html?state=pairing      a fixed state for screenshots: pairing | failed | ending | repair | ended
//   /dev/pairing.html?dev=1              lets the .env.local token stand in when nothing is stored
//   double tap on the glasses            reloads the page, to prove the session survives it
//
// Live status here comes from polling the shell snapshot over HTTP. The app proper gets it from
// the T3 client instead.
import {
  CreateStartUpPageContainer,
  OsEventTypeList,
  RebuildPageContainer,
  TextContainerProperty,
  TextContainerUpgrade,
  waitForEvenAppBridge,
} from "@evenrealities/even_hub_sdk";
import type { Origin, Session } from "../config/session.ts";
import { pickStore } from "../config/session.ts";
import { startPhone } from "../phone/app.ts";
import { mountPhonePage } from "../phone/page.ts";
import { hostOf, unpaired, type PhoneState } from "../phone/state.ts";
import { pairText } from "../hud/screens/pair.ts";

const root = document.getElementById("phone")!;
const params = new URLSearchParams(location.search);
const NAME = "pairing";
const DAY = 86_400_000;

async function glasses() {
  const bridge = await waitForEvenAppBridge();
  const text = (content: string) =>
    new TextContainerProperty({ xPosition: 0, yPosition: 0, width: 576, height: 288, isEventCapture: 1, containerID: 1, containerName: NAME, content });
  let ready: Promise<unknown> | null = null;
  return {
    bridge,
    show(content: string) {
      if (!ready) {
        ready = bridge
          .createStartUpPageContainer(new CreateStartUpPageContainer({ containerTotalNum: 1, textObject: [text(content)] }))
          .then((r) => r !== 0 && bridge.rebuildPageContainer(new RebuildPageContainer({ containerTotalNum: 1, textObject: [text(content)] })));
        return;
      }
      ready = ready.then(() => bridge.textContainerUpgrade(new TextContainerUpgrade({ containerID: 1, containerName: NAME, content })));
    },
  };
}

function hudText(state: PhoneState): string {
  if (state.kind !== "paired") return pairText(unpaired(state)!, "glasses");
  const { session, live } = state;
  const n = live.needsYou;
  const needs = n === null ? "" : n === 0 ? "All clear." : `${n} ${n === 1 ? "thread needs" : "threads need"} you.`;
  const connection = { connecting: "Connecting...", live: "Live.", offline: "Offline." }[live.connection];
  return `T3ven Realities\n\nPaired with ${session.serverName}.\n${connection} ${needs}\n\n(the HUD takes over here)`;
}

function fixture(kind: string): PhoneState {
  const now = Date.now();
  const session: Session = {
    source: "paired",
    origin: "https://bob.tail3b824a.ts.net" as Origin,
    token: "fixture",
    serverName: "bob",
    sessionId: null,
    expiresAt: kind === "ending" ? now + 2 * DAY : now - DAY,
    pairedAt: now - 28 * DAY,
  };
  switch (kind) {
    case "pairing":
      return { kind: "pairing", origin: session.origin, keep: null };
    case "failed":
      return { kind: "failed", error: { kind: "unreachable", origin: session.origin, allowed: true }, address: session.origin, keep: null };
    case "repair":
      return { kind: "unpaired", address: session.origin, notice: null, keep: { ...session, expiresAt: now + 2 * DAY } };
    case "ending":
      return { kind: "paired", session, live: { connection: "live", needsYou: 0 } };
    default:
      return { kind: "ended", session, reason: "expired" };
  }
}

/** Counts threads waiting on the operator. A 401 means the session died. */
async function poll(session: Session): Promise<number | "unauthorized"> {
  const res = await fetch(`${session.origin}/api/orchestration/shell`, {
    headers: { authorization: `Bearer ${session.token}`, "x-t3-orchestration-protocol": "2" },
  });
  if (res.status === 401) return "unauthorized";
  if (!res.ok) throw new Error(`shell answered ${res.status}`);
  const { threads } = (await res.json()) as { threads: { pendingRuntimeRequest: unknown }[] };
  return threads.filter((t) => t.pendingRuntimeRequest).length;
}

async function main() {
  const hud = await glasses();
  const fixed = params.get("state");
  if (fixed) {
    const state = fixture(fixed);
    mountPhonePage(root, { pair() {}, pairAgain() {}, keep() {}, forget() {}, saveEar: () => false, clearEar() {}, resetT3po: async () => {}, loadModels() {}, setT3poModel: async () => {}, testEar() {}, setAutoSend() {}, setSpeech() {}, setRest() {}, removePhrase() {}, setLearning() {}, setListen() {}, setSwitch() {}, runCheck() {}, allowRefused() {}, refreshModels() {}, setDigest() {}, saveDigestAddress: () => false, setCorrection() {}, setEngine() {}, setWake: () => false, refreshWake() {}, undoT3po() {} }).render(state, Date.now());
    hud.show(hudText(state));
    return;
  }

  hud.bridge.onEvenHubEvent((e) => {
    const ev = e.sysEvent ?? e.textEvent;
    if (ev?.eventType === OsEventTypeList.DOUBLE_CLICK_EVENT) location.reload();
  });

  let pollTimer: ReturnType<typeof setInterval> | undefined;
  const app = await startPhone({
    root,
    store: await pickStore(hud.bridge),
    dev: import.meta.env.DEV && params.get("dev") ? { origin: import.meta.env.VITE_T3_ORIGIN, token: import.meta.env.VITE_T3_TOKEN } : {},
    onState: (state) => {
      hud.show(hudText(state));
      console.log(`[pairing] ${state.kind}${"session" in state ? ` ${hostOf(state.session.origin)}` : ""}`);
    },
    onSession: (session) => {
      clearInterval(pollTimer);
      if (!session) return;
      void hud.bridge.getLocalStorage("t3ven.session.v1").then(
        (v) => console.log(`[pairing] bridge storage holds the session: ${v !== ""}`),
        () => console.log("[pairing] bridge storage unavailable"),
      );
      const tick = () =>
        poll(session).then(
          (n) => (n === "unauthorized" ? void app.recheck() : app.setLive({ connection: "live", needsYou: n })),
          () => app.setLive({ connection: "offline", needsYou: null }),
        );
      setTimeout(tick, 0);
      pollTimer = setInterval(tick, 15_000);
    },
  });

  const link = new URLSearchParams(location.hash.slice(1)).get("pair");
  if (link) {
    history.replaceState(null, "", location.pathname + location.search);
    const form = root.querySelector("form[data-form]") as HTMLFormElement | null;
    const address = form?.querySelector("input[name=address]") as HTMLInputElement | null;
    if (form && address) {
      address.value = link;
      form.requestSubmit();
    }
  }
}

void main().catch((e) => console.error(`[pairing] ${String(e)}`));
