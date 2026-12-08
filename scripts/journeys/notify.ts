// Notifications: the notifier watches T3, and the Even app's poll gets a card when a thread stops.
import type { Journey } from "../lib/journey.ts";

export const notify: Journey = {
  feature: "notify",
  scenario: "approval",
  async run(j) {
    const port = String(20_000 + Math.floor(Math.random() * 20_000));
    j.background("notify", ["scripts/notify-watch.ts"], {
      VITE_T3_ORIGIN: j.fakeOrigin(),
      VITE_T3_TOKEN: "fake",
      NOTIFY_PORT: port,
      T3VEN_NOTIFY_ALL: "1",
      NTFY_TOPIC: "",
    });
    await j.logged("notify", /Even poll at/);
    const poll = async (receivedIds: string[] = []) => {
      const r = await fetch(`http://127.0.0.1:${port}/even/notify`, { method: "POST", body: JSON.stringify({ receivedIds }) });
      const body = (await r.json()) as { notification: { available: boolean; id?: string; title?: string; description?: string } };
      j.note(`= poll ${JSON.stringify(receivedIds)} -> ${JSON.stringify(body)}`);
      return body.notification;
    };
    if ((await poll()).available) throw new Error("the notifier offered a card before anything stopped");
    await j.see(/asked for OK[\s\S]*migrate staging/);
    await j.press("click");
    await j.choose(/^Open$/);
    await j.press("click");
    await j.choose(/^Allow$/);
    await j.server(/runtime-request\.respond on migrate staging/);
    await j.logged("notify", /even-outbox/);
    const card = await poll();
    if (!card.available || card.title !== "+ api: migrate staging") throw new Error(`expected the card "+ api: migrate staging", got ${JSON.stringify(card)}`);
    const widget = await fetch(`http://127.0.0.1:${port}/even/widget`).then((r) => r.json() as Promise<{ status: string }>);
    j.note(`= widget ${JSON.stringify(widget)}`);
    if (widget.status !== "1 to look at") throw new Error(`widget says ${widget.status}`);
    if ((await poll([card.id!])).available) throw new Error("the card came back after the phone acknowledged it");
    await j.see(/staging migrated/);
    await j.shot("glasses-after-allow");
  },
};
