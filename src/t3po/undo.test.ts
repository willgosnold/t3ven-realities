import { describe, expect, test } from "bun:test";
import { view } from "../hud/loop.ts";
import { changed, finished, iso, labels, live, readOf, run, T0, tapLabel, textOf, working } from "../hud/screens/fixtures.ts";
import { stoppedAt } from "../hud/shell.ts";
import { top, type Msg } from "../hud/state.ts";
import type { T3Request } from "../t3/commands.ts";
import type { ThreadShell } from "../t3/types.ts";
import { launchCandidates, launcherOf, undoLaunches, type UndoClient } from "./undo.ts";

const MIN = 60_000;
/** T-3PO's latest run ran from T0-5m to T0-4m. */
const t3po = finished("t3po", { title: "T-3PO", tags: ["T-3PO"], latestRunStartedAt: iso(T0 - 5 * MIN), latestRunCompletedAt: iso(T0 - 4 * MIN) });
const madeAt = (id: string, ms: number, over: Partial<ThreadShell> = {}) => working(id, 4, { createdAt: iso(ms), ...over });
const launched = madeAt("child", T0 - 4.5 * MIN);
const transcript = (sender?: string) => ({ items: [{ item: { type: "user_message", text: "do it", ...(sender ? { senderThreadId: sender } : {}) } }] });
/** A thread T-3PO launched on another machine, over the link: T3 stamps the sender there as `linkedSender`. */
const linkedTranscript = (sender: string) => ({ items: [{ item: { type: "user_message", text: "do it", linkedSender: { environmentId: "env-bob", threadId: sender, title: "T-3PO" } } }] });

describe("launchCandidates", () => {
  test("live top-level threads created while T-3PO's latest run ran", () => {
    const threads = [
      launched,
      madeAt("before", T0 - 6 * MIN),
      madeAt("after", T0 - 3 * MIN),
      madeAt("archived", T0 - 4.5 * MIN, { archivedAt: iso(T0) }),
      madeAt("subagent", T0 - 4.5 * MIN, { parentThreadId: "child" }),
      t3po,
    ];
    expect(launchCandidates(t3po, threads).map((t) => t.id)).toEqual(["child"]);
  });

  test("nothing before T-3PO has run", () => {
    expect(launchCandidates({ ...t3po, latestRunStartedAt: null }, [launched])).toEqual([]);
  });
});

describe("launcherOf", () => {
  test("the sender of the first user message, which T3 stamps on a thread an agent launched", () => {
    expect(launcherOf(transcript("t3po"))).toBe("t3po");
    expect(launcherOf(transcript())).toBeNull();
    expect(launcherOf({ items: [] })).toBeNull();
    expect(launcherOf(null)).toBeNull();
  });

  test("the linked sender of a thread launched over a link from another machine", () => {
    expect(launcherOf(linkedTranscript("t3po"))).toBe("t3po");
  });
});

describe("undoLaunches", () => {
  function client(senders: Record<string, string | undefined>, linked = false) {
    const runs: T3Request[] = [];
    const c: UndoClient = {
      async get(path) {
        const id = decodeURIComponent(path.split("/")[4]!);
        const sender = senders[id];
        return linked && sender ? linkedTranscript(sender) : transcript(sender);
      },
      async run(req) {
        runs.push(req);
        return {};
      },
    };
    return { c, runs };
  }
  const commands = (runs: T3Request[]) => runs.map((r) => [r.payload.type, r.payload.threadId]);

  test("stops and archives a thread T-3PO launched", async () => {
    const { c, runs } = client({ child: "t3po" });
    expect((await undoLaunches(() => c, t3po, [t3po, launched])).map((t) => t.id)).toEqual(["child"]);
    expect(commands(runs)).toEqual([["thread.stop", "child"], ["thread.archive", "child"]]);
  });

  test("leaves a launched thread that has finished: its work is a card of its own", async () => {
    const { c, runs } = client({ child: "t3po" });
    expect(await undoLaunches(() => c, t3po, [{ ...launched, status: "completed" }])).toEqual([]);
    expect(runs).toEqual([]);
  });

  test("never touches a thread T3 does not say T-3PO launched, whatever its timing", async () => {
    const { c, runs } = client({ child: undefined, other: "someone-else" });
    expect(await undoLaunches(() => c, t3po, [launched, madeAt("other", T0 - 4.5 * MIN)])).toEqual([]);
    expect(runs).toEqual([]);
  });

  test("undoes a launch on another machine on that machine's client, and nothing on home's", async () => {
    const home = client({});
    const laptop = client({ child: "t3po" }, true);
    const onLaptop = { ...launched, machine: { id: "env-laptop", label: "laptop" } };
    const undone = await undoLaunches((t) => (t.machine?.id === "env-laptop" ? laptop.c : home.c), t3po, [t3po, onLaptop]);
    expect(undone.map((t) => [t.id, t.machine?.label])).toEqual([["child", "laptop"]]);
    expect(commands(laptop.runs)).toEqual([["thread.stop", "child"], ["thread.archive", "child"]]);
    expect(home.runs).toEqual([]);
  });
});

describe("Undo on T-3PO's card", () => {
  const tap = { type: "tap", target: null } as const;

  test("is the first row when T-3PO's latest run made a thread, and only on T-3PO's card", () => {
    expect(labels(view(run(live([t3po, launched]), tap).state))[0]).toBe("Undo");
    expect(labels(view(run(live([t3po]), tap).state))).not.toContain("Undo");
    expect(labels(view(run(live([t3po, { ...launched, status: "completed" }]), tap).state))).not.toContain("Undo");
    const other = finished("other", { latestRunStartedAt: t3po.latestRunStartedAt, latestRunCompletedAt: t3po.latestRunCompletedAt });
    expect(labels(view(run(live([other, launched]), tap).state))).not.toContain("Undo");
  });

  test("a tap goes back to Now, says Undoing at once, and asks the driver to undo T-3PO's launches", () => {
    const undone = tapLabel(run(live([t3po, launched]), tap).state, "Undo", view);
    expect(top(undone.state).kind).toBe("home");
    expect(view(undone.state).strip?.aside).toBe("Undoing");
    expect(undone.effects).toContainEqual({ type: "t3po.undo", threadId: "t3po" });
  });

  test("once undone, T-3PO's card reads Undone with the title, not the Started its reply said, and the strip says Undone", () => {
    const read: Msg = { type: "t3.read", threadId: "t3po", stop: stoppedAt(t3po), feed: readOf(t3po, "HUD:\nStarted: fix the oauth redirect\nin web.") };
    const onCard = run(live([t3po, launched]), read).state;
    expect(textOf(view(onCard))).toContain("Started: fix the oauth redirect");
    const undoing = tapLabel(run(onCard, tap).state, "Undo", view).state;
    const undone = run(undoing, { type: "t3po.undone", threadId: "t3po", titles: ["fix the oauth redirect"] }, changed({ ...launched, status: "interrupted", archivedAt: iso(T0) })).state;
    expect(view(undone).strip?.aside).toBe("Undone");
    expect(textOf(view(undone))).toContain("Undone: fix the oauth redirect");
    expect(textOf(view(undone))).not.toContain("Started");
    const again = run(undone, changed({ ...t3po, latestRunCompletedAt: iso(T0 + MIN), updatedAt: iso(T0 + MIN) }), { ...read, stop: iso(T0 + MIN), feed: readOf(t3po, "HUD:\nA rebase replays commits.") }).state;
    expect(textOf(view(again))).toContain("A rebase replays commits.");
  });

  test("nothing undone says so, and the card keeps its reply", () => {
    const state = run(live([t3po]), { type: "t3po.undone", threadId: "t3po", titles: [] }).state;
    expect(view(state).strip?.aside).toBe("Nothing to undo");
    expect(textOf(view(state))).not.toContain("Undone");
  });
});
