// The phone page's Wake phrases section: the gateway's list, which the operator edits here, and,
// after words reached T-3PO, what it started with T-3PO's own Undo. Pure HTML; page.ts mounts it.
import { WAKE_DEFAULTS } from "../voice/address.ts";
import type { Remote } from "./models.ts";

export interface WakeView {
  phrases: Remote<string[]>;
  /** Titles of the threads T-3PO's latest run launched that still work: what its Undo would take back. */
  launched: readonly string[];
}

export const NO_WAKE: WakeView = { phrases: { kind: "loading" }, launched: [] };

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const said = (list: readonly string[]) => list.join(" and ");

/** Words T-3PO got and what it started, with Undo while the launch still works. */
function sentRow(launched: readonly string[]): string {
  if (!launched.length) return "";
  return `
      <div class="row" data-slot="t3po-sent">
        <div><div class="row-title">Sent to T-3PO</div><div class="row-sub">Started: ${esc(launched.join(", "))}</div></div>
        <button class="chip" data-action="t3po-undo">Undo</button>
      </div>`;
}

export function wakeCard(view: WakeView): string {
  const p = view.phrases;
  const intro = `<p class="meta">Words that start with one of these go to T-3PO from any screen, and from desk tools through the gateway. Everything else goes where it was going.</p>`;
  let body: string;
  if (p.kind === "loading") body = `<p class="meta">Asking the gateway...</p>`;
  else if (p.kind === "unavailable") {
    body = `
      <div class="row" data-slot="wake">
        <div><div class="row-title">Unavailable: ${esc(p.why)}</div><div class="row-sub">The glasses listen for ${esc(said(WAKE_DEFAULTS))} until the gateway answers.</div></div>
        <button class="chip" data-action="wake-retry">Try again</button>
      </div>`;
  } else {
    const last = p.value.length === 1;
    const rows = p.value.map(
      (x) => `
      <div class="row" data-slot="wake-phrase">
        <div class="row-title">${esc(x)}</div>
        <button class="chip" data-action="wake-remove" data-key="${esc(x)}"${last || p.saving ? " disabled" : ""}>Remove</button>
      </div>`,
    );
    const failed = p.failed ? `<p class="ear-line bad" role="status">The gateway did not take the change.</p>` : "";
    body = `${rows.join("")}
      <form class="row ear" data-wake novalidate>
        <label class="field"><span>Add a phrase</span>
          <input name="wake-phrase" placeholder="Hey Jarvis" autocapitalize="words" autocomplete="off" autocorrect="off" spellcheck="false" />
          <small data-error="wake-phrase"></small>
        </label>
        <button class="primary" type="submit"${p.saving ? " disabled" : ""}>${p.saving ? "Saving..." : "Add"}</button>
      </form>${failed}`;
  }
  return `
    <section class="card settings" aria-label="Wake phrases">
      <h2>Wake phrases</h2>
      ${sentRow(view.launched)}
      ${intro}
      ${body}
    </section>`;
}
