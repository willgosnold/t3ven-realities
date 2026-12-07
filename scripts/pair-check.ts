#!/usr/bin/env bun
// Pairs with the live T3 server the way the phone page does, proves the session opens the socket,
// then revokes it and proves the app would say "pair again". Leaves nothing behind.
//
//   bun scripts/pair-check.ts [--origin https://bob.tail3b824a.ts.net]
//
// Everything it creates is labelled t3ven-pairing-test. No token is printed.
import { homedir } from "node:os";
import { join } from "node:path";
import { checkSession, pair, parsePairing } from "../src/config/pairing.ts";

const LABEL = "t3ven-pairing-test";
const args = process.argv.slice(2);
const flagValue = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

function t3(...argv: string[]): string {
  const out = Bun.spawnSync(["t3", ...argv], { stdout: "pipe", stderr: "pipe" });
  if (out.exitCode !== 0) throw new Error(`t3 ${argv.slice(0, 3).join(" ")} failed: ${out.stderr.toString().trim()}`);
  return out.stdout.toString();
}

const step = (msg: string) => console.log(`ok   ${msg}`);
function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

interface Labelled {
  id?: string;
  sessionId?: string;
  label?: string;
  client?: { label?: string };
}
const leftovers = () => {
  const sessions = (JSON.parse(t3("auth", "session", "list", "--json")) as Labelled[]).filter((s) => s.client?.label === LABEL);
  const links = (JSON.parse(t3("auth", "pairing", "list", "--json")) as Labelled[]).filter((l) => l.label === LABEL);
  return { sessions, links };
};

async function openSocket(origin: string, token: string): Promise<string> {
  const res = await fetch(`${origin}/api/auth/websocket-ticket/rpc`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
  });
  assert(res.ok, `websocket ticket answered ${res.status}`);
  const { ticket } = (await res.json()) as { ticket: string };
  const wsUrl = `${origin.replace(/^http/, "ws")}/ws?orchestrationProtocol=2&wsTicket=${encodeURIComponent(ticket)}`;
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const timer = setTimeout(() => (ws.close(), reject(new Error("socket sent nothing in 15 s"))), 15_000);
    ws.onopen = () =>
      ws.send(JSON.stringify({ _tag: "Request", id: "1", tag: "orchestration.subscribeShell", payload: { requestCompletionMarker: true }, headers: [] }));
    ws.onmessage = (e) => {
      const frames = [JSON.parse(String(e.data))].flat() as { _tag: string; requestId?: string }[];
      const chunk = frames.find((f) => f._tag === "Chunk");
      if (!chunk) return;
      clearTimeout(timer);
      ws.send(JSON.stringify({ _tag: "Ack", requestId: chunk.requestId }));
      ws.close();
      resolve("first shell chunk");
    };
    ws.onerror = () => (clearTimeout(timer), reject(new Error("socket error")));
  });
}

async function main() {
  const runtime = (await Bun.file(join(homedir(), ".t3/userdata/server-runtime.json")).json()) as { origin: string };
  const target = flagValue("origin") ?? runtime.origin;
  const before = leftovers();
  assert(before.sessions.length === 0 && before.links.length === 0, `${LABEL} items exist before the run; revoke them first`);

  let sessionId: string | null = null;
  try {
    const issued = JSON.parse(t3("auth", "pairing", "create", "--label", LABEL, "--ttl", "2m", "--json")) as {
      credential: string;
    };
    step("created a one-time pairing code");

    // The operator pastes a link; feed one through the same parser the phone page uses.
    const parsed = parsePairing(`${target}/pair#token=${issued.credential}`, "");
    assert(parsed.ok, "the pairing link did not parse");

    const bad = await pair({ ...parsed.request, code: "2222222222ZZ" }, { fetch, now: Date.now });
    assert(!bad.ok && bad.error.kind === "rejected", `a wrong code should be rejected, got ${JSON.stringify(bad)}`);
    step("a wrong code is rejected with a plain reason");

    const result = await pair(parsed.request, { fetch, now: Date.now, clientLabel: LABEL });
    assert(result.ok, `pairing failed: ${JSON.stringify(!result.ok && result.error)}`);
    const { session } = result;
    sessionId = session.sessionId;
    assert(sessionId, "the server did not name the session");
    const days = ((session.expiresAt ?? 0) - Date.now()) / 86_400_000;
    step(`paired with "${session.serverName}" at ${session.origin}; session ends in ${days.toFixed(1)} days`);

    const again = await pair(parsed.request, { fetch, now: Date.now });
    assert(!again.ok && again.error.kind === "rejected", "a used code should not pair twice");
    step("the code cannot be used twice");

    const live = await checkSession(session, { fetch, now: Date.now });
    assert(live.kind === "live", `session check: ${JSON.stringify(live)}`);
    step("the server accepts the session");

    step(`the session opened the socket and received the ${await openSocket(session.origin, session.token)}`);

    t3("auth", "session", "revoke", sessionId);
    sessionId = null;
    const dead = await checkSession(session, { fetch, now: Date.now });
    assert(dead.kind === "dead" && dead.reason === "revoked", `after revoke: ${JSON.stringify(dead)}`);
    step('after revoking, the app sees the session as dead and would say "pair again"');
  } finally {
    if (sessionId) t3("auth", "session", "revoke", sessionId);
    for (const link of leftovers().links) if (link.id) t3("auth", "pairing", "revoke", link.id);
  }

  const after = leftovers();
  assert(after.sessions.length === 0 && after.links.length === 0, `left behind: ${JSON.stringify(after)}`);
  step(`nothing labelled ${LABEL} is left on the server`);
}

await main().catch((e) => {
  console.error(`FAIL ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});
