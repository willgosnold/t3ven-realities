// The notifier's HTTP side: the Even app's poll and its widget, over the notifier's own state.
import { caller, funnelRefused } from "../tailnet/trust.ts";
import { poll, still, widget, type Outbox, type Watch } from "./core.ts";

/** What the notifier knows: the alerts waiting for the glasses, and the shell they came from. */
export interface Mailbox {
  outbox: Outbox;
  watch: Watch;
}

export interface NotifyHttpOptions {
  log(entry: object): void;
  now?(): number;
}

const noStore = { "cache-control": "no-store" };

/** `GET .../widget` and `POST .../notify`. Tailscale Serve mounts them at /even and may or may not strip it. */
export function notifyRoutes(box: Mailbox, opts: NotifyHttpOptions): (req: Request) => Promise<Response> {
  const now = opts.now ?? Date.now;
  return async (req) => {
    // Open to the tailnet, as the Even app polls it with no secret. Never to Funnel.
    if (caller(req.headers, null).kind === "funnel") return funnelRefused();
    const url = new URL(req.url);
    if (req.method === "GET" && url.pathname.endsWith("/widget")) {
      box.outbox = still(box.outbox, box.watch, now());
      return Response.json({ status: widget(box.outbox) }, { headers: noStore });
    }
    if (req.method !== "POST" || !url.pathname.endsWith("/notify")) return new Response("not found", { status: 404 });
    const body = (await req.json().catch(() => ({}))) as { receivedIds?: unknown };
    const receivedIds = Array.isArray(body.receivedIds) ? body.receivedIds.filter((x): x is string => typeof x === "string") : [];
    const r = poll(still(box.outbox, box.watch, now()), receivedIds);
    box.outbox = r.outbox;
    opts.log({ route: "even-poll", recipient: req.headers.get("x-evenhub-recipient-id"), receivedIds, reply: r.reply });
    return Response.json(r.reply, { headers: noStore });
  };
}
