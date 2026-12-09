// The notifier's HTTP side: the Even app's poll and its widget, over the notifier's own state.
import { admit, caller, funnelRefused, LOGIN_HEADER, trustFile, type Trust } from "../tailnet/trust.ts";
import type { RefusalLog } from "../tailnet/refused.ts";
import type { MachineId, T3Health } from "../src/t3/types.ts";
import { t3Status } from "../src/config/services.ts";
import { poll, still, widget, type Outbox, type Watch } from "./core.ts";

/** What the notifier knows: the alerts waiting for the glasses, and each machine's shell they came from. */
export interface Mailbox {
  outbox: Outbox;
  watches: Map<MachineId, Watch>;
}

export interface NotifyHttpOptions {
  /** The operator. A poll takes alerts off the queue, so only theirs may. Null: nobody may. */
  trust: Trust | null;
  log(entry: object): void;
  now?(): number;
  /** Where a poll refused for its page's origin is remembered, for the phone page to allow. */
  refused?: RefusalLog;
  /** The notifier's hold on T3, for GET .../v1/status. */
  health?(): T3Health;
}

const noStore = { "cache-control": "no-store" };

/** Why a poll was refused, and what the operator changes if it was the Even app. */
function refusal(headers: Headers, trust: Trust | null): string {
  const login = headers.get(LOGIN_HEADER);
  const origin = headers.get("origin");
  if (!trust) return `refused a poll: no operator login is known, so no poll is taken; set "login" in ${trustFile()}`;
  if (!login) return "refused a poll with no tailnet login: Tailscale Serve adds one only for a request from the operator's own device";
  if (caller(new Headers({ [LOGIN_HEADER]: login }), trust).kind !== "operator") return `refused a poll from ${login}, who is not ${trust.login}`;
  return `refused a poll from ${origin}; if it is the Even app, allow it on the phone page or add it to "origins" in ${trustFile()}`;
}

/** `GET .../widget` and `POST .../notify`. Tailscale Serve mounts them at /even and may or may not strip it. */
export function notifyRoutes(box: Mailbox, opts: NotifyHttpOptions): (req: Request) => Promise<Response> {
  const now = opts.now ?? Date.now;
  return async (req) => {
    if (caller(req.headers, opts.trust).kind === "funnel") return funnelRefused();
    const url = new URL(req.url);
    // The widget's line is a count, and it takes nothing, so the tailnet may read it.
    if (req.method === "GET" && url.pathname.endsWith("/widget")) {
      box.outbox = still(box.outbox, box.watches, now());
      return Response.json({ status: widget(box.outbox) }, { headers: noStore });
    }
    if (opts.refused && url.pathname.endsWith("/v1/refused")) return opts.refused.route(req);
    // Its hold on T3 and nothing else, so the phone page and scripts/services.sh can say when it lost T3.
    if (req.method === "GET" && opts.health && url.pathname.endsWith("/v1/status")) {
      return Response.json({ version: 1, ...t3Status(opts.health()) }, { headers: { ...noStore, "access-control-allow-origin": "*" } });
    }
    if (req.method !== "POST" || !url.pathname.endsWith("/notify")) return new Response("not found", { status: 404 });
    // A poll acknowledges and offers alerts, so a stray one would take them from the glasses.
    // The notifier has no secret, as the Even app sends none: the operator's login is the only key.
    if (!(await admit(req, opts.trust, () => false))) {
      opts.refused?.note(req.headers);
      opts.log({ route: "even-poll-refused", why: refusal(req.headers, opts.trust), origin: req.headers.get("origin"), waiting: box.outbox.pending.length });
      return Response.json({ error: "not the operator on the tailnet" }, { status: 401, headers: noStore });
    }
    const body = (await req.json().catch(() => ({}))) as { receivedIds?: unknown };
    const receivedIds = Array.isArray(body.receivedIds) ? body.receivedIds.filter((x): x is string => typeof x === "string") : [];
    const r = poll(still(box.outbox, box.watches, now()), receivedIds);
    box.outbox = r.outbox;
    opts.log({ route: "even-poll", recipient: req.headers.get("x-evenhub-recipient-id"), receivedIds, reply: r.reply });
    return Response.json(r.reply, { headers: noStore });
  };
}
