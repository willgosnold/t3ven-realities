// The shell: boots the bridge, owns the one State, runs effects, paints pages.
import { waitForEvenAppBridge, type EvenAppBridge } from "@evenrealities/even_hub_sdk";
import { update, view } from "../hud/loop.ts";
import { INPUT_MSGS, initialState, type Msg } from "../hud/state.ts";
import { connectT3 } from "../t3/client.ts";
import { onlyTitled } from "../t3/filter.ts";
import { createDrivers, run } from "./drivers.ts";
import { createStreams, route, type Streams } from "./events.ts";
import { createRenderer } from "./render.ts";

const DATA_PAINT_MS = 300;

const origin = import.meta.env.VITE_T3_ORIGIN as string | undefined;
const token = import.meta.env.VITE_T3_TOKEN as string | undefined;
const titleFilter = (import.meta.env.VITE_T3_TITLE_FILTER as string | undefined) ?? "";

export function log(msg: string): void {
  console.log(`[t3ven-realities] ${msg}`);
  const el = document.getElementById("status");
  if (el) el.textContent = `T3ven Realities: ${msg}`;
}

export interface App {
  bridge: EvenAppBridge;
  dispatch(msg: Msg): void;
  streams: Streams;
}

/** Starts the HUD. Resolves to null when the T3 origin or token is missing. */
export async function startApp(): Promise<App | null> {
  const bridge = await waitForEvenAppBridge();
  const renderer = createRenderer(bridge, log);
  if (!origin || !token) {
    log("missing VITE_T3_ORIGIN / VITE_T3_TOKEN (run scripts/dev-env.sh)");
    renderer.paint({ body: { kind: "text", text: "T3ven Realities\n\nMissing VITE_T3_ORIGIN / VITE_T3_TOKEN.\nRun scripts/dev-env.sh and restart." } });
    return null;
  }

  const streams = createStreams();
  let state = initialState();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let paintedAt = 0;

  const paint = () => {
    clearTimeout(timer);
    timer = undefined;
    paintedAt = Date.now();
    renderer.paint(view(state));
  };
  const paintSoon = () => {
    timer ??= setTimeout(paint, Math.max(0, paintedAt + DATA_PAINT_MS - Date.now()));
  };

  function dispatch(msg: Msg) {
    const step = update(state, msg);
    state = step.state;
    step.effects.forEach((e) => run(drivers, e));
    if (INPUT_MSGS.has(msg.type)) paint();
    else paintSoon();
  }

  const drivers = createDrivers({
    bridge,
    get client() {
      return client;
    },
    dispatch,
    log,
    streams,
  });
  const client = connectT3({
    origin,
    token,
    onStatus(status) {
      log(status);
      dispatch({ type: "t3.connection", status });
    },
    onShellItems(items) {
      dispatch({ type: "t3.shell", items: onlyTitled(items, titleFilter) });
    },
  });
  bridge.onEvenHubEvent((e) => {
    const msg = route(e, renderer.shown, streams);
    if (msg) dispatch(msg);
  });
  paint();
  return { bridge, dispatch, streams };
}
