// Pocket: the glasses in any browser. It paints the containers `layout` makes for the active
// profile, and turns a touch pad, the keyboard, a mic button and a text field into the same Msgs
// the glasses send. Its Simulate group can make it behave like the bad case of a hardware guess.
import { browserStore } from "../../config/session.ts";
import { patch, type Container, type Page } from "../../hud/page.ts";
import type { Msg } from "../../hud/state.ts";
import { devProfile } from "../dev.ts";
import { POCKET, type Profile } from "../profile.ts";
import { createStreams, type Painted, type Surface } from "../surface.ts";
import { browserMic } from "./mic.ts";
import { idlePad, padCaption, padStep, PAD_TIMING, type PadEvent, type PadGesture } from "./pad.ts";
import { createPainter } from "./paint.ts";
import { captureList, press, show, type Shown } from "./shown.ts";
import { delayOf, echoesOf, NO_SIMULATE, phantomOf, simulatedGestures, survives, type Simulate } from "./simulate.ts";

export interface PocketDom {
  screen: HTMLCanvasElement;
  pad: HTMLElement;
  /** Press and hold to talk; a short press starts talking and a tap on the pad ends it. */
  talk: HTMLElement;
  form: HTMLFormElement;
  words: HTMLTextAreaElement;
}

const KEYS: Record<string, PadGesture> = { ArrowDown: "next", ArrowUp: "previous", Enter: "tap", Escape: "double" };

/** Keys belong to the page unless a field or the settings sheet has them. */
const typing = (e: KeyboardEvent) => e.target instanceof HTMLElement && (e.target.closest("input, textarea, select, [contenteditable]") !== null || e.target.closest("[data-sheet]") !== null);

export interface Pocket extends Surface {
  /** Pocket's Simulate group, in force from the next gesture and the next paint. */
  simulate(sim: Simulate): void;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** `landed` hears each page as it lands on the canvas, for the journey page. */
export function pocketSurface(dom: PocketDom, log: (msg: string) => void, device: Profile = devProfile(POCKET), landed?: (boxes: Container[], call: Painted["call"]) => void): Pocket {
  const streams = createStreams();
  const painter = createPainter(dom.screen, device);
  const mic = browserMic((frame) => streams.audio.emit(frame), log);
  let shown: Shown | null = null;
  let sim = NO_SIMULATE;
  let send: (msg: Msg) => void = () => {};
  let painted: (p: Painted) => void = () => {};
  /** Paints land one at a time, in order, as bridge calls do. */
  let painting: Promise<void> = Promise.resolve();
  let pad = idlePad;
  let timer: ReturnType<typeof setTimeout> | undefined;

  /** Every gesture shows on the pad at once, before the loop answers. */
  const flash = (g: PadGesture) => {
    dom.pad.dataset.gesture = g;
    if (g !== "hold.start") setTimeout(() => dom.pad.dataset.gesture === g && delete dom.pad.dataset.gesture, 160);
  };

  function gesture(g: PadGesture) {
    flash(g);
    if (!survives(g, sim)) return;
    for (const ms of echoesOf(g, sim)) (ms ? setTimeout(() => arrive(g), ms) : arrive(g));
  }

  /** One event on the glasses' side: a list moves its highlight itself, anything else goes to the app. */
  function arrive(g: PadGesture) {
    const step = press(shown, g, simulatedGestures(device.gestures, sim));
    if (step.shown !== shown) {
      shown = step.shown;
      painter.draw(shown);
    }
    if (step.msg) send(step.msg);
  }

  function feed(e: PadEvent) {
    const step = padStep(pad, e, PAD_TIMING);
    pad = step.pad;
    clearTimeout(timer);
    if (step.wakeAt !== null) timer = setTimeout(() => feed({ kind: "tick", t: performance.now() }), Math.max(0, step.wakeAt - performance.now()));
    step.out.forEach(gesture);
  }

  function listenPad() {
    const p = dom.pad;
    p.addEventListener("pointerdown", (e) => {
      p.setPointerCapture(e.pointerId);
      feed({ kind: "down", x: e.clientX, y: e.clientY, t: e.timeStamp });
    });
    p.addEventListener("pointermove", (e) => feed({ kind: "move", x: e.clientX, y: e.clientY, t: e.timeStamp }));
    p.addEventListener("pointerup", (e) => feed({ kind: "up", t: e.timeStamp }));
    p.addEventListener("pointercancel", (e) => feed({ kind: "cancel", t: e.timeStamp }));
    p.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  function listenKeys() {
    window.addEventListener("keydown", (e) => {
      if (typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === " ") {
        e.preventDefault();
        if (!e.repeat) gesture("hold.start");
        return;
      }
      const g = KEYS[e.key];
      if (!g) return;
      e.preventDefault();
      gesture(g);
    });
    window.addEventListener("keyup", (e) => {
      if (e.key === " " && !typing(e)) gesture("hold.end");
    });
  }

  /** The mic button talks whatever the simulation drops: it is the phone's own button. */
  function listenTalk() {
    let downAt = 0;
    dom.talk.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      dom.talk.setPointerCapture(e.pointerId);
      downAt = e.timeStamp;
      flash("hold.start");
      send({ type: "hold.start" });
    });
    const release = (e: PointerEvent) => {
      delete dom.pad.dataset.gesture;
      if (e.timeStamp - downAt >= PAD_TIMING.holdMs) send({ type: "hold.end" });
    };
    dom.talk.addEventListener("pointerup", release);
    dom.talk.addEventListener("pointercancel", release);
    dom.talk.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  /** Typed or dictated words, as Wispr Flow writes them into any field. Enter sends; Shift+Enter is a new line. */
  function listenWords() {
    const submit = () => {
      const text = dom.words.value.trim();
      if (!text) return;
      send({ type: "typed", text });
      dom.words.value = "";
      dom.words.blur();
    };
    dom.form.addEventListener("submit", (e) => {
      e.preventDefault();
      submit();
    });
    dom.words.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
      e.preventDefault();
      submit();
    });
  }

  /**
   * Shows the page. A simulated slow rebuild blanks the screen first, the flicker the glasses
   * show, and taps meanwhile land on the page still shown, as on the glasses.
   */
  async function land(page: Page, active: Profile) {
    const p = patch(shown?.boxes ?? null, show(shown, page, active).boxes);
    if (p.kind === "none") return;
    const call = p.kind === "rebuild" ? "rebuild" : "upgrade";
    const t0 = performance.now();
    const delay = delayOf(call, sim);
    if (delay) {
      if (call === "rebuild") painter.draw(null);
      await sleep(delay);
    }
    shown = show(shown, page, active);
    painter.draw(shown);
    landed?.(shown.boxes, call);
    painted({ call, ms: Math.round(performance.now() - t0) });
    const phantom = phantomOf(sim);
    if (phantom && !captureList(shown)) setTimeout(() => send({ type: "scroll", edge: phantom.edge }), phantom.ms);
  }

  return {
    kind: "pocket",
    profile: device,
    store: browserStore(),
    streams,
    firmware: () => sim.bursts,
    paint(page, active) {
      const caption = padCaption(active.hardware.hold);
      const label = dom.pad.querySelector("span");
      if (label && label.textContent !== caption) {
        label.textContent = caption;
        dom.pad.setAttribute("aria-label", `Touch pad: ${caption}`);
      }
      painting = painting.then(() => land(page, active)).catch((e) => log(`paint failed: ${String(e)}`));
    },
    simulate(next) {
      sim = next;
    },
    listen(events) {
      send = events.input;
      painted = events.painted;
      listenPad();
      listenKeys();
      listenTalk();
      listenWords();
    },
    mic: (on) => mic.set(on),
    exit: () => log("exit: the glasses would close the app here; pocket stays open"),
  };
}
