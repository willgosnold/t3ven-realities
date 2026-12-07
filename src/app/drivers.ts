// Effects out. One driver per Effect type; results come back as Msgs.
import type { EvenAppBridge } from "@evenrealities/even_hub_sdk";
import type { Effect, Msg } from "../hud/state.ts";
import type { T3Client } from "../t3/client.ts";
import type { Streams } from "./events.ts";

export interface DriverContext {
  bridge: EvenAppBridge;
  client: T3Client;
  dispatch(msg: Msg): void;
  log(msg: string): void;
  streams: Streams;
}

/** The type makes an Effect without a driver a compile error. */
export type Drivers = { [K in Effect["type"]]: (effect: Extract<Effect, { type: K }>) => void };

const REPLY_GAP_MS = 1500;

export function createDrivers(ctx: DriverContext): Drivers {
  return {
    "app.exit": () => void ctx.bridge.shutDownPageContainer(1),
    "t3.fetchReply": latestOnly(REPLY_GAP_MS, async (e) => {
      const reply = await ctx.client.latestReply(e.threadId);
      ctx.dispatch({ type: "t3.reply", threadId: e.threadId, at: e.at, reply });
    }, ctx.log),
    "t3.respond": (e) => {
      ctx.client
        .dispatch({ type: "runtime-request.respond", commandId: crypto.randomUUID(), threadId: e.threadId, requestId: e.requestId, decision: e.decision })
        .catch((err) => ctx.log(`approval failed: ${String(err)}`));
    },
  };
}

export function run(drivers: Drivers, effect: Effect): void {
  (drivers[effect.type] as (e: Effect) => void)(effect);
}

/** One call in flight. Calls that arrive meanwhile collapse into the latest, run `gapMs` after. */
function latestOnly<E>(gapMs: number, call: (e: E) => Promise<void>, log: (msg: string) => void): (e: E) => void {
  let busy = false;
  let next: E | null = null;
  const go = (e: E) => {
    if (busy) {
      next = e;
      return;
    }
    busy = true;
    call(e)
      .catch((err) => log(`${String(err)}`))
      .finally(() =>
        setTimeout(() => {
          busy = false;
          const queued = next;
          next = null;
          if (queued) go(queued);
        }, gapMs),
      );
  };
  return go;
}
