// The Models section's rows besides T-3PO's: the digest that writes the cards, the ear's
// correction pass, the ear's engine, and one line for the parts that run with no choice. Each
// choice lives on the service that makes the call, so
// the rows show what the service says, and a service that is down or older shows as unavailable,
// never as a control that does nothing. Pure HTML; page.ts mounts it.
import { DIGEST_EFFORTS, type DigestModel, type DigestSettings } from "../digest/client.ts";
import type { CorrectionStats } from "../voice/corrections.ts";
import { CORRECTION_EFFORTS, type Correction, type CorrectionModel, type EarSettings } from "../voice/earSettings.ts";
import { REVISE_WITHIN_MS } from "../voice/protocol.ts";
import type { SpeechBy, VoiceSettings } from "./voice.ts";

/** What the page knows of a service's settings. */
export type Remote<T> =
  | { kind: "loading" }
  | { kind: "ok"; value: T; saving: boolean; failed: boolean }
  | { kind: "unavailable"; why: string };

export interface ModelsView {
  digest: { url: string; custom: boolean; state: Remote<DigestSettings> };
  /** Null until the operator sets up the ear. */
  ear: Remote<EarSettings> | null;
  /** How often the ear's correction arrived in time. Null: not known, or an ear older than its counts. */
  corrections: CorrectionStats | null;
  /** T3 Code's Suggest next prompt, from the server's settings. Null: not known. */
  suggestions: boolean | null;
}

export const NO_MODELS: ModelsView = { digest: { url: "", custom: false, state: { kind: "loading" } }, ear: null, corrections: null, suggestions: null };

/** Measured in docs/DIGEST.md: a digest's delay after its turn ends. */
export const DIGEST_COST: Record<Exclude<DigestModel, "off">, string> = { haiku: "about 3 s", sonnet: "about 4 s", opus: "about 2 s" };

/** Measured in docs/EAR.md: a correction's median, at low effort, against the ear's 1.5 s cutoff. */
export const CORRECTION_COST: Record<Exclude<CorrectionModel, "off">, string> = { haiku: "about 1.0 s", sonnet: "about 1.4 s, half dropped", opus: "about 1.1 s, 1 in 6 dropped" };

const NAMES: Record<string, string> = { haiku: "Haiku 5.5", sonnet: "Sonnet 5.5", opus: "Opus 5.5", off: "Off" };
const ENGINES: Record<string, string> = { parakeet: "Parakeet TDT 0.6B v2", "parakeet-unified": "Parakeet unified 0.6B" };
const engineName = (id: string) => ENGINES[id] ?? id;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const option = (value: string, label: string, selected: boolean) => `<option value="${esc(value)}"${selected ? " selected" : ""}>${esc(label)}</option>`;
const failedLine = (failed: boolean, what: string) => (failed ? `<p class="ear-line bad" role="status">${esc(what)} did not take the change.</p>` : "");

function unavailable(slot: string, title: string, why: string, retry: string) {
  return `
      <div class="row" data-slot="${slot}">
        <div><div class="row-title">${title}</div><div class="row-sub">${esc(why)}</div></div>
        <button class="chip" data-action="${retry}">Try again</button>
      </div>`;
}

/** The digest row: which model writes the cards, or Off for the reply's first lines. */
export function digestRow(d: ModelsView["digest"], editing: boolean): string {
  if (editing) {
    return `
    <form class="row ear" data-digest-address novalidate>
      <div class="row-title">Card summaries</div>
      <p class="row-sub">The digest service. Leave the address empty to use the one beside your T3 server.</p>
      <label class="field">
        <span>Address</span>
        <input name="digest-address" value="${d.custom ? esc(d.url) : ""}" placeholder="${d.custom ? "" : esc(d.url)}" inputmode="url"
          autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false" />
        <small data-error="digest-address"></small>
      </label>
      <button class="primary" type="submit">Save</button>
      <button class="quiet" type="button" data-action="digest-address-cancel">Cancel</button>
    </form>`;
  }
  const s = d.state;
  const address = `<button class="quiet test" type="button" data-action="digest-address">Address: ${esc(d.url.replace(/^https?:\/\//, ""))}</button>`;
  if (s.kind === "loading") return `<div class="row" data-slot="digest-model"><div><div class="row-title">Card summaries</div><div class="row-sub">Asking the digest service...</div></div></div>${address}`;
  if (s.kind === "unavailable") return unavailable("digest-model", "Card summaries", `Unavailable: ${s.why}. Cards show the reply's first lines.`, "models-retry") + address;
  const { model: m, effort } = s.value;
  const who = effort ? `${NAMES[m]} at ${effort} effort` : NAMES[m];
  const sub = m === "off" ? "Off: cards show the reply's first lines, with no model call." : `${who} writes each finished card in four short lines, ${DIGEST_COST[m]} after it stops${effort && effort !== "low" ? " at low effort, longer at this one" : ""}. Until then, and if it fails, cards show the reply's first lines.`;
  const choices = (["haiku", "sonnet", "opus", "off"] as const).map((x) => option(x, x === "off" ? "Off" : `${NAMES[x]}, ${DIGEST_COST[x]}`, x === m));
  const disabled = s.saving ? " disabled" : "";
  // A service older than the setting reports no effort, so it gets no control that would do nothing.
  const efforts = effort && m !== "off" ? DIGEST_EFFORTS.map((x) => option(x, `${x[0]!.toUpperCase()}${x.slice(1)} effort${x === "low" ? "" : ", slower"}`, x === effort)) : null;
  return `
      <div class="row ear" data-slot="digest-model">
        <div class="row-title">Card summaries</div>
        <p class="row-sub">${esc(sub)}</p>
        <label class="field"><span>Summary model</span><select data-action="digest-model"${disabled}>${choices.join("")}</select></label>
        ${efforts ? `<label class="field"><span>Summary effort</span><select data-action="digest-effort"${disabled}>${efforts.join("")}</select></label>` : ""}
      </div>${failedLine(s.failed, "The digest service")}${address}`;
}

/** Measured in docs/EAR.md on the operator's 40 recordings: word errors shown, and first words after speech starts. */
export const SPEECH_COST: Record<SpeechBy, string> = {
  ear: "The ear: 3.4% word errors, first words in about 0.5 s.",
  t3: "T3 Code: 5.2% with the ear's correction, first words in about 2.2 s.",
};

/** Who writes down what the operator says, and with T3's speech who corrects it. Kept on this device. */
export function speechRow(voice: Pick<VoiceSettings, "speech" | "correctedBy">): string {
  const pick = (action: string, label: string, now: SpeechBy, names: Record<SpeechBy, string>) =>
    `<label class="field"><span>${label}</span><select data-action="${action}">${(["ear", "t3"] as const).map((x) => option(x, names[x], x === now)).join("")}</select></label>`;
  const cleanup = `T3's own cleanup takes 2.0 to 2.4 s, so it misses the ${(REVISE_WITHIN_MS / 1000).toFixed(1)} s cutoff today.`;
  return `
      <div class="row ear" data-slot="speech">
        <div class="row-title">Speech to text</div>
        <p class="row-sub">${esc(SPEECH_COST.ear)}<br>${esc(SPEECH_COST.t3)}<br>Both on your own 40 recordings. T3 Code serves one take at a time, so a take on the glasses and dictation at your desk refuse each other.</p>
        ${pick("speech", "Speech to text", voice.speech, { ear: "The ear", t3: "T3 Code" })}
        ${voice.speech === "t3" ? `<p class="row-sub">${esc(cleanup)}</p>${pick("corrected-by", "Corrected by", voice.correctedBy, { ear: "The ear's correction", t3: "T3's own cleanup" })}` : ""}
      </div>`;
}

/** The parts that run with no choice, as the ear reports them, so the operator sees everything that runs. Read only. */
export function fixedRow(ear: ModelsView["ear"]): string {
  const parts = ear?.kind === "ok" ? ear.value.fixed : [];
  if (!parts.length) return "";
  return `
      <div class="row" data-slot="fixed-models">
        <div><div class="row-title">Fixed, no choice</div><div class="row-sub">${esc(parts.map((p) => `${p.name} ${p.does}.`).join(" "))}</div></div>
      </div>`;
}

/** Below this share in time over the last day, the row says what the operator can change. */
export const IN_TIME_GOOD = 0.8;

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

/**
 * One line on how often the correction arrived in time over the last day, every source together,
 * and a second only when fewer than 8 in 10 did, saying what the operator can change. Nothing
 * before the ear has counted anything.
 */
export function correctionTiming(stats: CorrectionStats | null, correction: Correction): string {
  const day = stats?.windows.day;
  if (!day?.all.asked) return "";
  const { asked, inTime, p50Ms, p90Ms } = day.all;
  const yours = asked - day.probe.asked;
  const who = yours === 0 ? ", all hourly checks" : yours < asked ? `, ${yours} of them yours` : "";
  const times = p50Ms !== null && p90Ms !== null ? ` Typical ${seconds(p50Ms)}, slow ones ${seconds(p90Ms)}.` : "";
  const line = `<p class="row-sub" data-slot="correction-timing">In time ${inTime} of ${asked} in the last day${who}.${times}</p>`;
  if (asked < 5 || inTime / asked >= IN_TIME_GOOD) return line;
  const cutoff = seconds(stats!.limitMs);
  const advice =
    correction.effort !== "low"
      ? "Low effort answers fastest: set Correction effort to Low."
      : correction.model !== "haiku"
        ? "Haiku 5.5 answers fastest: pick it as the Correction model."
        : "Haiku 5.5 at low effort is already the fastest pick, so the delay is not a setting here. Off stops asking.";
  return `${line}<p class="row-sub ear-line bad" data-slot="correction-late">Too many come later than ${cutoff}, and a late one leaves your words as heard. ${advice}</p>`;
}

/** The correction row and the engine row, both read from the ear. */
export function earRows(ear: ModelsView["ear"], corrections: CorrectionStats | null = null): string {
  if (!ear) {
    return `
      <div class="row" data-slot="correction-model"><div><div class="row-title">Voice correction</div><div class="row-sub">Set up the ear first, under Settings.</div></div></div>
      <div class="row" data-slot="engine"><div><div class="row-title">Voice engine</div><div class="row-sub">Set up the ear first, under Settings.</div></div></div>`;
  }
  if (ear.kind === "loading") return `<div class="row" data-slot="correction-model"><div><div class="row-title">Voice correction</div><div class="row-sub">Asking the ear...</div></div></div>`;
  if (ear.kind === "unavailable") return unavailable("correction-model", "Voice correction", `Unavailable: ${ear.why}`, "models-retry") + unavailable("engine", "Voice engine", `Unavailable: ${ear.why}`, "models-retry");
  const { correction, cutoffMs, engine } = ear.value;
  const m = correction.model;
  const off = m === "off";
  const cutoff = `${(cutoffMs / 1000).toFixed(1)} s`;
  const sub = m === "off"
    ? "Off: what you say is sent as the ear heard it."
    : `${NAMES[m]} fixes names and punctuation in what you say to a thread, ${CORRECTION_COST[m]}. A correction later than ${cutoff} is dropped and the raw text stays.`;
  const models = (["haiku", "sonnet", "opus", "off"] as const).map((x) => option(x, x === "off" ? "Off" : `${NAMES[x]}, ${CORRECTION_COST[x]}`, x === correction.model));
  const efforts = CORRECTION_EFFORTS.map((x) => option(x, `${x[0]!.toUpperCase()}${x.slice(1)} effort${x === "low" ? "" : ", slower"}`, x === correction.effort));
  const disabled = ear.saving ? " disabled" : "";
  const engines = engine.installed.map((x) => option(x, engineName(x), x === engine.next));
  const later = engine.next !== engine.running ? ` ${engineName(engine.next)} from the next restart; ${engineName(engine.running)} until then.` : "";
  return `
      <div class="row ear" data-slot="correction-model">
        <div class="row-title">Voice correction</div>
        <p class="row-sub">${esc(sub)} Applies from your next words.</p>
        ${off ? "" : correctionTiming(corrections, correction)}
        <label class="field"><span>Correction model</span><select data-action="correction-model"${disabled}>${models.join("")}</select></label>
        ${off ? "" : `<label class="field"><span>Correction effort</span><select data-action="correction-effort"${disabled}>${efforts.join("")}</select></label>`}
      </div>${failedLine(ear.failed, "The ear")}
      <label class="row" data-slot="engine">
        <div><div class="row-title">Voice engine</div><div class="row-sub">${esc(`Writes the final text of what you say. Applies when the ear restarts.${later}`)}</div></div>
        <select class="pick" data-action="engine"${disabled}>${engines.join("")}</select>
      </label>`;
}

/** One line under Quick reply when T3 Code will not suggest a reply, and how to change that. */
export const suggestionsLine = (on: boolean | null): string =>
  on === false ? `<p class="note" data-slot="suggestions-off">T3 Code's Suggest next prompt is off, so no row leads with its guess. Turn it on in T3 Code: Settings, Labs.</p>` : "";
