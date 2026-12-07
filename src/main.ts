// The shell: boots the bridge, owns the single Hud value, diffs PageSpecs onto the glasses.
import {
  CreateStartUpPageContainer,
  ListContainerProperty,
  ListItemContainerProperty,
  OsEventTypeList,
  RebuildPageContainer,
  TextContainerProperty,
  TextContainerUpgrade,
  waitForEvenAppBridge,
  type EvenAppBridge,
  type EvenHubEvent,
} from "@evenrealities/even_hub_sdk";
import {
  applyShellItems,
  initialHud,
  onInput,
  reconcile,
  render,
  replyNeeded,
  withReply,
  type Effect,
  type Hud,
  type Input,
  type PageSpec,
} from "./hud/model.ts";
import { connectT3, type T3Client } from "./t3/client.ts";
import { onlyTitled } from "./t3/filter.ts";

const RENDER_THROTTLE_MS = 300;
const REPLY_REFETCH_GAP_MS = 1500;
const FULL = { xPosition: 0, yPosition: 0, width: 576, height: 288, isEventCapture: 1 };
const LIST_ID = 1;
const TEXT_ID = 2;

const origin = import.meta.env.VITE_T3_ORIGIN as string | undefined;
const token = import.meta.env.VITE_T3_TOKEN as string | undefined;
const titleFilter = (import.meta.env.VITE_T3_TITLE_FILTER as string | undefined) ?? "";

const log = (msg: string) => {
  console.log(`[t3ven-realities] ${msg}`);
  const el = document.getElementById("status");
  if (el) el.textContent = `T3ven Realities: ${msg}`;
};

function pageContainer(spec: PageSpec) {
  if (spec.kind === "list") {
    return {
      containerTotalNum: 1,
      listObject: [
        new ListContainerProperty({
          ...FULL,
          containerID: LIST_ID,
          containerName: spec.name,
          itemContainer: new ListItemContainerProperty({
            itemCount: spec.items.length,
            itemName: spec.items,
            isItemSelectBorderEn: 1,
          }),
        }),
      ],
    };
  }
  return {
    containerTotalNum: 1,
    textObject: [
      new TextContainerProperty({
        ...FULL,
        containerID: TEXT_ID,
        containerName: spec.name,
        content: spec.content,
      }),
    ],
  };
}

async function main() {
  const bridge = await waitForEvenAppBridge();
  let hud: Hud = initialHud();
  let client: T3Client | null = null;
  let last: PageSpec | null = null;
  let started = false;
  let queue: Promise<unknown> = Promise.resolve();
  let lastRenderAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  /** Sends the minimal bridge call for the change, serialized so calls never overlap. */
  function paint(spec: PageSpec): Promise<unknown> {
    const prev = last;
    last = spec;
    if (!started) {
      started = true;
      return bridge
        .createStartUpPageContainer(new CreateStartUpPageContainer(pageContainer(spec)))
        .then((r) => {
          // A reloaded page finds the host's startup page already created; take it over instead.
          if (r !== 0) return bridge.rebuildPageContainer(new RebuildPageContainer(pageContainer(spec)));
        });
    }
    if (prev && prev.kind === "text" && spec.kind === "text" && prev.name === spec.name) {
      if (prev.content === spec.content) return Promise.resolve();
      return bridge.textContainerUpgrade(
        new TextContainerUpgrade({ containerID: TEXT_ID, containerName: spec.name, content: spec.content }),
      );
    }
    if (prev && prev.kind === "list" && spec.kind === "list" && prev.name === spec.name &&
        prev.items.length === spec.items.length && prev.items.every((s, i) => s === spec.items[i])) {
      return Promise.resolve();
    }
    return bridge.rebuildPageContainer(new RebuildPageContainer(pageContainer(spec)));
  }

  function flush() {
    clearTimeout(timer);
    timer = undefined;
    lastRenderAt = Date.now();
    const spec = render(hud);
    queue = queue.then(() => paint(spec)).catch((e) => log(`render failed: ${String(e)}`));
  }

  function scheduleRender() {
    if (timer) return;
    const wait = Math.max(0, lastRenderAt + RENDER_THROTTLE_MS - Date.now());
    timer = setTimeout(flush, wait);
  }

  /** Fetches the on-screen thread's reply whenever it is missing or stale. One fetch at a time. */
  let fetchingReply = false;
  function syncReply() {
    const need = client && !fetchingReply ? replyNeeded(hud) : null;
    if (!need || !client) return;
    fetchingReply = true;
    client
      .latestReply(need.threadId)
      .then((reply) => {
        hud = withReply(hud, need.threadId, { at: need.at, reply });
        flush();
      })
      .catch((e) => log(`reply fetch failed: ${String(e)}`))
      .finally(() => {
        fetchingReply = false;
        setTimeout(syncReply, REPLY_REFETCH_GAP_MS);
      });
  }

  function run(effect: Effect) {
    if (effect.type === "exit") {
      void bridge.shutDownPageContainer(1);
      return;
    }
    client
      ?.dispatch({
        type: "runtime-request.respond",
        commandId: crypto.randomUUID(),
        threadId: effect.threadId,
        requestId: effect.requestId,
        decision: effect.decision,
      })
      .catch((e) => log(`approval failed: ${String(e)}`));
  }

  function handle(input: Input) {
    const out = onInput(hud, input, last ?? render(hud));
    hud = out.hud;
    out.effects.forEach(run);
    flush(); // input feels instant; only the shell stream is throttled
    syncReply();
  }

  bridge.onEvenHubEvent((e) => {
    const input = toInput(e, last?.kind === "text");
    if (input) handle(input);
  });

  if (!origin || !token) {
    log("missing VITE_T3_ORIGIN / VITE_T3_TOKEN (run scripts/dev-env.sh)");
    await paint({ kind: "text", name: "config", content: "T3ven Realities\n\nMissing VITE_T3_ORIGIN / VITE_T3_TOKEN.\nRun scripts/dev-env.sh and restart." });
    return;
  }

  flush();
  client = connectT3({
    origin,
    token,
    onStatus(connection) {
      hud = { ...hud, connection };
      log(connection);
      scheduleRender();
    },
    onShellItems(items) {
      hud = reconcile({ ...hud, shell: applyShellItems(hud.shell, onlyTitled(items, titleFilter)) });
      scheduleRender();
      syncReply();
    },
  });
}

/** Maps SDK events to model inputs. Missing eventType means click; missing index means 0. */
function toInput(e: EvenHubEvent, onTextPage: boolean): Input | null {
  if (e.listEvent) {
    const t = e.listEvent.eventType ?? OsEventTypeList.CLICK_EVENT;
    if (t === OsEventTypeList.CLICK_EVENT) return { type: "click", index: e.listEvent.currentSelectItemIndex ?? 0 };
    if (t === OsEventTypeList.DOUBLE_CLICK_EVENT) return { type: "double" };
    return null;
  }
  const ev = e.sysEvent ?? e.textEvent;
  if (!ev) return null;
  const t = ev.eventType ?? OsEventTypeList.CLICK_EVENT;
  if (t === OsEventTypeList.DOUBLE_CLICK_EVENT) return { type: "double" };
  if (t === OsEventTypeList.CLICK_EVENT && onTextPage) return { type: "click", index: 0 };
  return null;
}

void main().catch((e) => log(`fatal: ${String(e)}`));
