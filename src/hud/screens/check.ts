// The first-day check: one step per hardware guess, each asking the operator to do one thing and
// answering itself where it can. It sees whether a hold and its release arrive, times page
// rebuilds and text updates as they land, asks by tap what the operator reads in the glyph
// and brightness samples, and counts the scroll events of short and long swipes. At the end the
// phone sets the switches. While it is on top the app paints with every answer optimistic
// (`activeProfile`) and its gestures skip `settle`, so nothing it probes is filtered out.
import { CHECK, CHECK_STEPS, heard, swipeFindings, swipesOf, timed, verdict, type CheckStep, type Findings } from "../check.ts";
import type { Item, Page } from "../page.ts";
import { pop, replace, type Effect, type Msg, type Screen, type ScreenModule, type State, type Step } from "../state.ts";
import { MIC_DOT } from "../text.ts";

type Check = Extract<Screen, { kind: "check" }>;

export const startCheck = (): Check => ({ kind: "check", step: "intro", found: {}, samples: [], heard: [] });

/** Steps that answer a guess, numbered for the strip. */
const NUMBERED: readonly CheckStep[] = CHECK_STEPS.filter((s) => s !== "intro" && s !== "done");

const strip = (s: Check, title: string) => ({ text: "First-day check", aside: NUMBERED.includes(s.step) ? `${NUMBERED.indexOf(s.step) + 1}/${NUMBERED.length} ${title}` : title });

const text = (s: Check, title: string, body: string, hint?: string): Page => ({ strip: strip(s, title), body: { kind: "text", text: body }, ...(hint && { hint }) });

const answers = (s: Check, yes: string, no: string): Item[] => [
  { label: yes, target: { kind: "check", step: s.step, answer: true } },
  { label: no, target: { kind: "check", step: s.step, answer: false } },
];

/** Line 2 holds what a font with the glyphs answer draws; line 1 is the same in ASCII. */
const GLYPHS = `1  Resume, naive cafe - "ok" ... o\n2  Résumé, naïve café – “ok” … ${MIC_DOT}\nIs line 2 whole, like line 1?`;

function face(state: State, s: Check): Page {
  const f = verdict(s.found, state.profile.hardware);
  switch (s.step) {
    case "intro":
      return text(s, "", "Eight steps, about two minutes. Each asks you to do one thing.\nAt the end the phone sets its Hardware switches.", "Tap to start. Double tap leaves.");
    case "hold":
      return text(s, "Hold", "Hold the ring for a second, then let go.\n\nIf the system menu opens instead, close it, then tap.", "Hold, or tap if a hold does nothing.");
    case "release":
      return text(s, "Release", "Got the hold. Now let go.", "Waiting for the release...");
    case "rebuild": {
      const where = `Timing page rebuilds, ${s.samples.length} of ${CHECK.rebuildSamples}`;
      // Every sample swaps the page between a list and a text page, which only a rebuild can do. The
      // check paints with every answer on, so a menu here is a firmware list.
      return s.samples.length % 2
        ? text(s, "Rebuild", `${where}.\nWatch for a flicker.`)
        : { strip: strip(s, "Rebuild"), body: { kind: "menu", items: [{ label: `${where}.` }, { label: "Watch for a flicker." }] } };
    }
    case "update":
      return text(s, "Update", `Timing text updates, ${s.samples.length} of ${CHECK.updateSamples}.\n${"=".repeat(s.samples.length * 4)}>`);
    case "glyphs":
      return { strip: strip(s, "Glyphs"), body: { kind: "menu", detail: GLYPHS, items: answers(s, "Yes, line 2 is whole", "No, it has gaps or boxes") } };
    case "levels":
      return {
        strip: strip(s, "Brightness"),
        body: { kind: "menu", detail: "The top and bottom lines are dim.\nDo they look dimmer than this line?", items: answers(s, "Yes, dimmer", "No, the same") },
        hint: "This bottom line is dim.",
      };
    case "swipe": {
      // Never a physical direction: a temple and the ring may disagree about which way is down.
      const n = swipesOf(s.heard).length;
      const body =
        n < CHECK.shortSwipes
          ? `Swipe towards the next line: three short swipes, the same way each time.\n\nShort swipes: ${n} of ${CHECK.shortSwipes}.`
          : n < CHECK.shortSwipes + CHECK.longSwipes
            ? `Now three long swipes the same way, each as long as you can make it.\n\nLong swipes: ${n - CHECK.shortSwipes} of ${CHECK.longSwipes}.`
            : "Six swipes. Counting their events.";
      return text(s, "Swipe", body, "Double tap leaves.");
    }
    case "mic":
      // Talk, so a device that sends nothing for silence still shows whether audio keeps coming.
      return text(s, "Mic", `The mic stays open for a minute. Keep talking, or read anything aloud.\n\n${s.samples[0] ?? 0} of ${CHECK.micMs / 100} frames so far.`, "Double tap leaves.");
    case "done": {
      const yes = (b: boolean) => (b ? "yes" : "no");
      return text(
        s,
        "Done",
        `Hold ${yes(f.hold)}   Release ${yes(f.release)}   Rebuild quick ${yes(f.rebuild)}\nUpdate quick ${yes(f.update)}   Accents ${yes(f.glyphs)}   Dim ${yes(f.levels)}\nSwipe as Even ${yes(f.swipeNext)}   Long swipe further ${yes(f.swipeSteps)}\nOpen mic ${yes(f.openMic)}\n\nThe switches are set. The phone shows the table to paste.`,
        "Tap or double tap to leave.",
      );
    }
  }
}

const next = (step: CheckStep): CheckStep => CHECK_STEPS[CHECK_STEPS.indexOf(step) + 1] ?? "done";

/** Moves on with what this step found. Reaching the end saves the switches. */
function advance(state: State, s: Check, found: Findings, to: CheckStep = next(s.step)): Step {
  const effects: Effect[] = to === "done" ? [{ type: "hardware.save", found }] : [];
  return { state: replace(state, { kind: "check", step: to, found, samples: [], heard: [] }), effects };
}

const nothing = (state: State): Step => ({ state, effects: [] });

function timing(state: State, s: Check, msg: Msg): Step {
  const [call, count, fast, what] =
    s.step === "rebuild" ? (["rebuild", CHECK.rebuildSamples, CHECK.rebuildFastMs, "rebuild"] as const) : (["upgrade", CHECK.updateSamples, CHECK.updateFastMs, "text update"] as const);
  const key = s.step === "rebuild" ? "rebuild" : "update";
  if (msg.type === "check.due" && msg.step === s.step) return advance(state, s, { ...s.found, [key]: timed(s.samples, fast, what) });
  if (msg.type !== "painted" || msg.call !== call) return nothing(state);
  const samples = [...s.samples, msg.ms];
  if (samples.length < count) return { state: replace(state, { ...s, samples }), effects: [] };
  return advance(state, s, { ...s.found, [key]: timed(samples, fast, what) });
}

export const check: ScreenModule<Check> = {
  view: face,

  update(state, s, msg) {
    if (msg.type === "double") return { state: pop(state), effects: [] };
    const found = s.found;
    switch (s.step) {
      case "intro":
        return msg.type === "tap" ? advance(state, s, found) : nothing(state);
      case "hold":
        if (msg.type === "hold.start") return advance(state, s, { ...found, hold: { value: true, how: "a hold arrived" } });
        // A release with no hold before it still says both reach the app.
        if (msg.type === "hold.end") return advance(state, s, { ...found, hold: { value: true, how: "a release arrived" }, release: { value: true, how: "a release arrived" } }, "rebuild");
        if (msg.type === "tap") return advance(state, s, { ...found, hold: { value: false, how: "no hold arrived; you tapped" }, release: { value: false, how: "not testable without a hold" } }, "rebuild");
        return nothing(state);
      case "release":
        if (msg.type === "hold.end") return advance(state, s, { ...found, release: { value: true, how: "the release arrived" } });
        if (msg.type === "tap" || (msg.type === "check.due" && msg.step === "release"))
          return advance(state, s, { ...found, release: { value: false, how: `no release within ${CHECK.releaseWaitMs / 1000} s of the hold` } });
        return nothing(state);
      case "rebuild":
      case "update":
        return timing(state, s, msg);
      case "glyphs":
      case "levels": {
        const t = msg.type === "tap" ? msg.target : null;
        if (t?.kind !== "check" || t.step !== s.step) return nothing(state);
        const how = s.step === "glyphs" ? (t.answer ? "you read line 2 whole" : "you saw gaps in line 2") : t.answer ? "you saw the dim lines dimmer" : "you saw every line alike";
        return advance(state, s, { ...found, [s.step]: { value: t.answer, how } });
      }
      case "swipe":
        if (msg.type === "check.due" && msg.step === "swipe") return advance(state, s, { ...found, ...swipeFindings(s.heard) });
        if (msg.type === "scroll") return { state: replace(state, { ...s, heard: [...s.heard, { kind: "scroll", edge: msg.edge, ...(msg.source && { source: msg.source }), at: msg.at ?? 0 }] }), effects: [] };
        if (msg.type === "tap") return { state: replace(state, { ...s, heard: [...s.heard, { kind: "tap", at: msg.at ?? 0 }] }), effects: [] };
        return nothing(state);
      case "mic":
        if (msg.type === "check.heard") return { state: replace(state, { ...s, samples: [msg.frames] }), effects: [] };
        if (msg.type === "check.due" && msg.step === "mic") return advance(state, s, { ...found, openMic: heard(s.samples[0] ?? 0) });
        return nothing(state);
      case "done":
        return msg.type === "tap" ? { state: pop(state), effects: [] } : nothing(state);
    }
  },

  wants(_state, s) {
    if (s.step === "release") return [{ type: "check.timer", step: "release", ms: CHECK.releaseWaitMs }];
    if (s.step === "rebuild" || s.step === "update") return [{ type: "check.timer", step: s.step, ms: CHECK.timingWaitMs }];
    if (s.step === "swipe") {
      const all = swipesOf(s.heard).length >= CHECK.shortSwipes + CHECK.longSwipes;
      return [{ type: "check.timer", step: "swipe", ms: all ? CHECK.swipeSettleMs : CHECK.swipeWaitMs }];
    }
    if (s.step === "mic") return [{ type: "check.mic", ms: CHECK.micMs }];
    return [];
  },

  talksTo: () => null,
};
