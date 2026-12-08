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
import { layout, patch, type Container, type Page } from "../../hud/page.ts";
import { menusOf, type Menus, type Profile } from "../profile.ts";
import type { Painted } from "../surface.ts";
import { createBridgeQueue, deadline, type Serial } from "./bridge.ts";

function sdkPage(containers: readonly Container[]) {
  const box = (c: Container) => ({
    xPosition: c.x, yPosition: c.y, width: c.w, height: c.h,
    containerID: c.id, containerName: c.name, isEventCapture: c.capture ? 1 : 0,
  });
  const textObject = containers.flatMap((c) =>
    c.kind === "text" ? [new TextContainerProperty({ ...box(c), paddingLength: c.pad, content: c.content, textColor: c.level })] : [],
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

async function confirm(call: Promise<boolean>, what: string): Promise<void> {
  if (!(await deadline(call, what))) throw new Error(`${what} rejected`);
}

export interface Renderer {
  /** The page last sent to the glasses. Taps resolve against it. */
  readonly shown: Page | null;
  /** How the shown page's menus were painted, so a tap finds its row the same way. */
  readonly menus: Menus;
  paint(page: Page, profile: Profile): void;
}

/**
 * `serial` is the bridge queue: pass the app's own so storage calls wait behind paints. `painted`
 * hears how long each rebuild or text update took on the bridge, queue wait excluded.
 */
export function createRenderer(
  bridge: EvenAppBridge,
  log: (msg: string) => void,
  serial: Serial = createBridgeQueue(),
  painted: (p: Painted) => void = () => {},
): Renderer {
  let shown: Page | null = null;
  let menus: Menus = "text";
  /** The last layout the bridge confirmed. Null after a failure, so the next paint rebuilds. */
  let onGlasses: Container[] | null = null;
  let started = false;

  async function send(next: Container[]) {
    const t0 = performance.now();
    const took = (call: Painted["call"]) => painted({ call, ms: Math.round(performance.now() - t0) });
    if (!started) {
      started = true;
      const r = await deadline(bridge.createStartUpPageContainer(new CreateStartUpPageContainer(sdkPage(next))), "startup");
      // A reloaded page finds the startup page already there. Take it over.
      if (r !== 0) await confirm(bridge.rebuildPageContainer(new RebuildPageContainer(sdkPage(next))), "rebuild");
      return;
    }
    const p = patch(onGlasses, next);
    if (p.kind === "rebuild") {
      await confirm(bridge.rebuildPageContainer(new RebuildPageContainer(sdkPage(next))), "rebuild");
      took("rebuild");
    }
    if (p.kind === "upgrade") {
      for (const c of p.texts) {
        const upgrade = new TextContainerUpgrade({ containerID: c.id, containerName: c.name, content: c.content });
        await confirm(bridge.textContainerUpgrade(upgrade), "upgrade");
      }
      took("upgrade");
    }
  }

  return {
    get shown() {
      return shown;
    },
    get menus() {
      return menus;
    },
    paint(page, profile) {
      const next = layout(page, profile);
      shown = page;
      menus = menusOf(profile);
      void serial(async () => {
        try {
          await send(next);
          onGlasses = next;
        } catch (e) {
          onGlasses = null;
          log(`render failed: ${String(e)}`);
        }
      });
    },
  };
}
