import { describe, expect, test } from "bun:test";
import { pairText } from "../hud/screens/pair.ts";
import type { Origin, Session } from "../config/session.ts";
import { update, view } from "../hud/loop.ts";
import { initialState, type State } from "../hud/state.ts";
import type { PhoneState } from "../phone/state.ts";
import type { ThreadShell } from "../t3/types.ts";
import { createLink, liveStatus, readNav, saveNav } from "./boot.ts";

const session = (token: string, over: Partial<Session> = {}): Session => ({
  source: "paired",
  origin: "https://bob.tail3b824a.ts.net" as Origin,
  token,
  serverName: "bob",
  sessionId: null,
  expiresAt: null,
  pairedAt: null,
  ...over,
});

const LIVE = { connection: "live", needsYou: 0 } as const;
const paired = (s: Session): PhoneState => ({ kind: "paired", session: s, live: LIVE });
const unpaired = (keep: Session | null = null): PhoneState => ({ kind: "unpaired", address: "", notice: null, keep });

/** A link whose clients record when they close, and a log of what it asked for. */
function link() {
  const log: string[] = [];
  const l = createLink({
    connect: (s) => {
      log.push(`connect ${s.token}`);
      return { close: () => log.push(`close ${s.token}`) };
    },
    reset: (why) => log.push(why === null ? "home" : `pair: ${pairText(why, "glasses").split("\n").slice(2).join(" ")}`),
  });
  return { follow: (...states: PhoneState[]) => states.forEach((s) => l.follow(s)), log, link: l };
}

describe("following the phone's session", () => {
  test("with no session the glasses show the pairing prompt and nothing connects", () => {
    const { follow, log, link: l } = link();
    follow(unpaired(), { kind: "pairing", origin: session("a").origin, keep: null });
    expect(log).toEqual([
      "pair: Not paired yet. Open T3ven on your phone to pair with your T3 server.",
      "pair: Pairing with bob.tail3b824a.ts.net...",
    ]);
    expect(l.client).toBeNull();
  });

  test("a pairing connects with that session and starts the HUD on home", () => {
    const { follow, log, link: l } = link();
    follow(unpaired(), paired(session("a")));
    expect(log.slice(1)).toEqual(["home", "connect a"]);
    expect(l.client).not.toBeNull();
  });

  test("live updates and a refreshed end date keep the same connection", () => {
    const { follow, log } = link();
    const a = session("a");
    follow(paired(a), { kind: "paired", session: a, live: { connection: "offline", needsYou: 3 } }, paired({ ...a, expiresAt: 99 }));
    expect(log).toEqual(["home", "connect a"]);
  });

  test("a re-pair keeps the old connection until the new session lands, then swaps it", () => {
    const { follow, log } = link();
    const a = session("a");
    follow(paired(a), unpaired(a), { kind: "pairing", origin: a.origin, keep: a });
    expect(log).toEqual(["home", "connect a"]);
    follow(paired(session("b")));
    expect(log).toEqual(["home", "connect a", "close a", "home", "connect b"]);
  });

  test("a dead session closes the connection and the glasses say to pair again", () => {
    const { follow, log, link: l } = link();
    const a = session("a");
    follow(paired(a), { kind: "ended", session: a, reason: "revoked" });
    expect(log.slice(2)).toEqual(["close a", "pair: Your session with bob ended. Open T3ven on your phone and pair again."]);
    expect(l.client).toBeNull();
  });

  test("forget closes the connection and brings back the prompt", () => {
    const { follow, log } = link();
    follow(paired(session("a")), unpaired());
    expect(log.slice(2)).toEqual(["close a", "pair: Not paired yet. Open T3ven on your phone to pair with your T3 server."]);
  });
});

const thread = (id: string, over: Partial<ThreadShell> = {}): ThreadShell => ({
  id,
  projectId: "p",
  title: id,
  status: "idle",
  pendingRuntimeRequest: null,
  lastError: null,
  updatedAt: "2026-01-01T00:00:00.000Z",
  settledAt: null,
  settledOverride: null,
  archivedAt: null,
  parentThreadId: null,
  unseen: null,
  ...over,
});

const withThreads = (...threads: ThreadShell[]): State => {
  const live = update(initialState(), { type: "t3.connection", status: "live" }).state;
  const items = [{ kind: "snapshot" as const, snapshotSequence: 0, threads, archivedThreads: [], projects: [], enrichment: false }];
  return update(live, { type: "t3.shell", items }).state;
};

describe("liveStatus", () => {
  test("has no count before the shell arrives", () => {
    expect(liveStatus(initialState())).toEqual({ connection: "connecting", needsYou: null });
  });

  test("counts the cards waiting on Now, the same number its strip shows", () => {
    const state = withThreads(
      thread("question", { pendingRuntimeRequest: { id: "r1", kind: "user_input", blocking: true } }),
      thread("approval", { pendingRuntimeRequest: { id: "r2", kind: "command", blocking: true } }),
      thread("failed", { status: "failed", unseen: "failed" }),
      thread("finished", { unseen: "finished" }),
      thread("failed and seen", { status: "failed" }),
      thread("running", { status: "running" }),
      thread("settled", { settledOverride: "settled" }),
      thread("snoozed", { snoozedUntil: "2999-01-01T00:00:00.000Z", snoozedAt: "2026-01-01T00:00:00.000Z" }),
      thread("archived", { status: "failed", unseen: "failed", archivedAt: "2026-01-01T00:00:00.000Z" }),
    );
    expect(liveStatus(state)).toEqual({ connection: "live", needsYou: 5 });
    expect(view(state).strip?.text).toStartWith("1/5 ");
    expect(liveStatus(withThreads(thread("running", { status: "running" })))).toEqual({ connection: "live", needsYou: 0 });
  });
});

describe("the saved screen stack", () => {
  test("round-trips the screens above home", () => {
    const state: State = { ...initialState(), nav: [{ kind: "home" }, { kind: "thread", threadId: "a" }, { kind: "approve", threadId: "a", requestId: "r" }] };
    expect(readNav(saveNav(state))).toEqual(state.nav.slice(1));
  });

  test("a reply read past its first page comes back on that page, and an older message on its own", () => {
    const latest: State = { ...initialState(), nav: [{ kind: "home" }, { kind: "thread", threadId: "a", spot: { kind: "latest", replyId: "m", page: 2 } }] };
    expect(readNav(saveNav(latest))).toEqual(latest.nav.slice(1));
    const older: State = { ...initialState(), nav: [{ kind: "home" }, { kind: "thread", threadId: "a", spot: { kind: "entry", id: "m0", page: 1 } }] };
    expect(readNav(saveNav(older))).toEqual(older.nav.slice(1));
  });

  test("the reader's edge comes back on the latest: the read it waited on is gone", () => {
    const state: State = { ...initialState(), nav: [{ kind: "home" }, { kind: "thread", threadId: "a", spot: { kind: "edge", before: null } }] };
    expect(readNav(saveNav(state))).toEqual([{ kind: "thread", threadId: "a" }]);
  });

  test("is not kept while the pairing prompt is up", () => {
    expect(saveNav({ ...initialState(), nav: [{ kind: "pair", why: { kind: "unpaired" } }] })).toBeNull();
  });

  test("keeps only what decodes, up to the first screen that does not", () => {
    expect(readNav(null)).toEqual([]);
    expect(readNav("not json")).toEqual([]);
    expect(readNav('{"kind":"thread"}')).toEqual([]);
    expect(readNav('[{"kind":"thread","threadId":"a"},{"kind":"gone"},{"kind":"thread","threadId":"b"}]')).toEqual([{ kind: "thread", threadId: "a" }]);
    expect(readNav('[{"kind":"thread","threadId":{"x":{"y":1}}}]')).toEqual([]);
    expect(readNav('[{"kind":"pair","why":{"kind":"unpaired"}}]')).toEqual([]);
  });

  test("a half-answered question card comes back at its first question", () => {
    const card = { kind: "question", threadId: "a", requestId: "r", picked: ["Red"], full: true };
    expect(readNav(JSON.stringify([{ kind: "thread", threadId: "a" }, card]))).toEqual([
      { kind: "thread", threadId: "a" },
      { kind: "question", threadId: "a", requestId: "r", picked: [], full: false },
    ]);
  });
});
