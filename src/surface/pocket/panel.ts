// The Simulate group in pocket's Settings sheet: switches that make pocket behave like the bad
// case of a hardware guess. They live in this browser and never reach the app's own answers.
import type { Store } from "../../config/session.ts";
import { decodeSimulate, SIMULATE_CHOICES, SIMULATE_KEY, type Simulate } from "./simulate.ts";

const seconds = (ms: number) => (ms ? `${ms / 1000} s` : "Off");

function html(sim: Simulate): string {
  const toggle = (key: "bursts" | "dropHolds" | "dropReleases", title: string, sub: string) => `
      <label class="row toggle">
        <div><div class="row-title">${title}</div><div class="row-sub">${sub}</div></div>
        <input type="checkbox" data-sim="${key}"${sim[key] ? " checked" : ""} />
      </label>`;
  const delay = (key: "rebuildMs" | "updateMs", title: string, sub: string) => `
      <label class="row">
        <div><div class="row-title">${title}</div><div class="row-sub">${sub}</div></div>
        <select class="pick" data-sim="${key}">${SIMULATE_CHOICES[key].map((ms) => `<option value="${ms}"${ms === sim[key] ? " selected" : ""}>${seconds(ms)}</option>`).join("")}</select>
      </label>`;
  return `
    <section class="card settings" aria-label="Simulate">
      <h2>Simulate</h2>
      <p class="meta">Make pocket behave like the bad case of a guess about the glasses, to feel the fallbacks before they arrive. Apart from the Hardware switches: both can be on at once.</p>
      ${toggle("dropHolds", "Drop holds", "The pad and the keys send no holds, as if the glasses kept them for the system menu.")}
      ${toggle("dropReleases", "Drop releases", "A hold starts, and letting go never arrives.")}
      ${toggle("bursts", "Repeat swipes", "Each swipe step arrives as three scroll events, and a scroll follows each page write, as other apps report of the glasses. Turn off A long swipe moves further to feel the G2's start. Lists move their own highlight, so a list still moves three rows.")}
      ${delay("rebuildMs", "Delay rebuilds", "A new kind of page blanks the screen, then shows this late.")}
      ${delay("updateMs", "Delay text updates", "Text that changes in place shows this late.")}
    </section>`;
}

/** Draws the group, applies the stored settings, and applies and stores every change. */
export async function mountSimulate(root: HTMLElement, store: Store, apply: (sim: Simulate) => void): Promise<void> {
  let sim = decodeSimulate(await store.get(SIMULATE_KEY).catch(() => null));
  apply(sim);
  root.innerHTML = html(sim);
  root.addEventListener("change", (e) => {
    const input = e.target as HTMLInputElement | HTMLSelectElement;
    const key = input.dataset.sim as keyof Simulate | undefined;
    if (!key) return;
    const value = input instanceof HTMLInputElement && input.type === "checkbox" ? input.checked : Number(input.value);
    sim = decodeSimulate(JSON.stringify({ ...sim, [key]: value }));
    apply(sim);
    store.set(SIMULATE_KEY, JSON.stringify(sim)).catch(() => {});
  });
}
