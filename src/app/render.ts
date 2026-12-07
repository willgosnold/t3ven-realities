// Pages out. Diffs the layout on the glasses against the next one and sends the cheapest call.
import {
  CreateStartUpPageContainer,
  ListContainerProperty,
  ListItemContainerProperty,
  RebuildPageContainer,
  TextContainerProperty,
  TextContainerUpgrade,
  type EvenAppBridge,
} from "@evenrealities/even_hub_sdk";
import { layout, patch, type Container, type Page } from "../hud/page.ts";

function sdkPage(containers: readonly Container[]) {
  const box = (c: Container) => ({
    xPosition: c.x, yPosition: c.y, width: c.w, height: c.h,
    containerID: c.id, containerName: c.name, isEventCapture: c.capture ? 1 : 0,
  });
  const textObject = containers.flatMap((c) =>
    c.kind === "text" ? [new TextContainerProperty({ ...box(c), paddingLength: c.pad, content: c.content })] : [],
  );
  const listObject = containers.flatMap((c) =>
    c.kind === "list"
      ? [new ListContainerProperty({
          ...box(c),
          itemContainer: new ListItemContainerProperty({ itemCount: c.items.length, itemName: c.items, isItemSelectBorderEn: 1 }),
        })]
      : [],
  );
  return { containerTotalNum: containers.length, ...(textObject.length && { textObject }), ...(listObject.length && { listObject }) };
}

const BRIDGE_TIMEOUT_MS = 3000;

/** A bridge call that never settles would jam the paint queue, so every call gets a deadline. */
function deadline<T>(call: Promise<T>, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} timed out`)), BRIDGE_TIMEOUT_MS);
  });
  return Promise.race([call, timeout]).finally(() => clearTimeout(timer));
}

async function confirm(call: Promise<boolean>, what: string): Promise<void> {
  if (!(await deadline(call, what))) throw new Error(`${what} rejected`);
}

export interface Renderer {
  /** The page last sent to the glasses. Taps resolve against it. */
  readonly shown: Page | null;
  paint(page: Page): void;
}

export function createRenderer(bridge: EvenAppBridge, log: (msg: string) => void): Renderer {
  let shown: Page | null = null;
  /** The last layout the bridge confirmed. Null after a failure, so the next paint rebuilds. */
  let onGlasses: Container[] | null = null;
  let started = false;
  let queue: Promise<unknown> = Promise.resolve();

  async function send(next: Container[]) {
    if (!started) {
      started = true;
      const r = await deadline(bridge.createStartUpPageContainer(new CreateStartUpPageContainer(sdkPage(next))), "startup");
      // A reloaded page finds the startup page already there. Take it over.
      if (r !== 0) await confirm(bridge.rebuildPageContainer(new RebuildPageContainer(sdkPage(next))), "rebuild");
      return;
    }
    const p = patch(onGlasses, next);
    if (p.kind === "rebuild") await confirm(bridge.rebuildPageContainer(new RebuildPageContainer(sdkPage(next))), "rebuild");
    if (p.kind === "upgrade") {
      for (const c of p.texts) {
        const upgrade = new TextContainerUpgrade({ containerID: c.id, containerName: c.name, content: c.content });
        await confirm(bridge.textContainerUpgrade(upgrade), "upgrade");
      }
    }
  }

  return {
    get shown() {
      return shown;
    },
    paint(page) {
      const next = layout(page);
      shown = page;
      queue = queue.then(() => send(next)).then(
        () => {
          onGlasses = next;
        },
        (e) => {
          onGlasses = null;
          log(`render failed: ${String(e)}`);
        },
      );
    },
  };
}
