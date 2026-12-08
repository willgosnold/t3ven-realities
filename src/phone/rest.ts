// The rest settings on the phone page, and where they live between launches.
import type { Store } from "../config/session.ts";
import { REST } from "../hud/rest.ts";
import type { RestSettings } from "../hud/state.ts";

const KEY = "t3ven.rest.v1";

/** The saved settings, else the defaults. A wait that is not one of the phone's choices reads as the default. */
export async function loadRest(store: Store): Promise<RestSettings> {
  const raw = await store.get(KEY).catch(() => null);
  try {
    const saved = (raw ? JSON.parse(raw) : {}) as { afterMs?: unknown; count?: unknown };
    const afterMs = REST.choices.find((ms) => ms === saved.afterMs);
    return {
      afterMs: afterMs === undefined ? REST.defaults.afterMs : afterMs,
      count: typeof saved.count === "boolean" ? saved.count : REST.defaults.count,
    };
  } catch {
    return REST.defaults;
  }
}

export const saveRest = (store: Store, settings: RestSettings): Promise<void> => store.set(KEY, JSON.stringify(settings));

/** `10 s`, `5 min`, `Never`. */
export const restLabel = (ms: number | null): string => (ms === null ? "Never" : ms < 60_000 ? `${ms / 1000} s` : `${ms / 60_000} min`);

/** What the Rest after row says. It promises a hold only while holds reach the app. */
export const restSub = (hold: boolean): string =>
  `The glasses go dark when you leave them alone, and show one line when a thread stops. A tap wakes them. ${hold ? "A hold talks at once." : "Then Talk, on a card's menu, talks."}`;
