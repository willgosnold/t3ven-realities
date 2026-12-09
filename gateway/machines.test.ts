// The gateway with two machines: bob (the fake T3 it pairs with) and a laptop bob links to. Every
// machine's cards in one deck, each naming its machine; T-3PO on bob starting work on the laptop;
// its Undo taking that back on the laptop; and a card moved from bob to the laptop.
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startFakeT3, type FakeT3 } from "../scripts/fake-t3.ts";
import type { Deck } from "./deck.ts";
import { startGateway, type Gateway } from "./gateway.ts";

setDefaultTimeout(20_000);
const SECRET = "test-secret";
let bob: FakeT3;
let laptop: FakeT3;
let gw: Gateway;

const post = async (path: string, json: unknown = {}) => {
  const res = await fetch(gw.url + path, { method: "POST", headers: { authorization: `Bearer ${SECRET}`, "content-type": "application/json" }, body: JSON.stringify(json) });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};
async function until(check: (deck: Deck) => boolean, ms = 8000): Promise<Deck> {
  const end = Date.now() + ms;
  for (;;) {
    const deck = gw.deck();
    if (check(deck)) return deck;
    if (Date.now() > end) throw new Error(`deck never matched: ${JSON.stringify(deck.cards.map((c) => [c.id, c.title, c.machine, c.lines]))}`);
    await Bun.sleep(25);
  }
}

beforeAll(async () => {
  laptop = startFakeT3("laptop", { speed: 0.02, epoch: Date.now() - 60_000, machine: "elitebook" });
  await laptop.ready;
  const links = join(mkdtempSync(join(tmpdir(), "gw-links-")), "links.json");
  const elitebook = { id: "env-elitebook", label: "elitebook", urls: [laptop.origin] };
  writeFileSync(links, JSON.stringify([elitebook]));
  bob = startFakeT3("finished", { speed: 0.02, epoch: Date.now() - 60_000, links });
  await bob.ready;
  gw = startGateway({
    t3: { origin: bob.origin, token: "fake" },
    secret: SECRET,
    only: "",
    t3poName: "T-3PO",
    machines: {
      hub: { list: async () => [{ ...elitebook, lastReachedAt: null }], pair: async () => ({ type: "credential", urls: [laptop.origin], credential: "FAKE-LINK" }) },
      file: join(mkdtempSync(join(tmpdir(), "gw-machines-")), "machines.json"),
    },
    log: () => {},
  });
});
afterAll(() => {
  gw?.stop();
  bob?.stop();
  laptop?.stop();
});

describe("gateway across machines", () => {
  test("one deck from both machines, each card naming its machine", async () => {
    const deck = await until((d) => d.cards.some((c) => c.machine === "elitebook") && d.cards.some((c) => c.machine === "fake T3"));
    expect(deck.cards.find((c) => c.title === "bench the new kernel")?.machine).toBe("elitebook");
  });

  test("T-3PO starts work on the machine the words name, says where, and Undo takes it back there", async () => {
    expect((await post("/v1/t3po/say", { text: "Start a new thread on the elitebook to fix the oauth redirect" })).status).toBe(200);
    const deck = await until((d) => d.cards.some((c) => c.title === "T-3PO" && c.lines.join("\n").includes("on elitebook")));
    expect(deck.cards.find((c) => c.title === "T-3PO")?.lines).toEqual(["Started: fix the oauth redirect", "in rig on elitebook"]);
    const undo = await post("/v1/t3po/undo");
    expect(undo.body.undone).toEqual([{ threadId: expect.stringMatching(/^elitebook-fake-linked-/), title: "fix the oauth redirect", machine: "elitebook" }]);
  });

  test("a card moves to the other machine: it leaves bob, and comes back as the laptop's", async () => {
    const before = await until((d) => d.cards.some((c) => c.id === "fake-finished"));
    expect(before.cards.find((c) => c.id === "fake-finished")?.machine).toBe("fake T3");
    const moved = await post("/v1/threads/fake-finished/move", { to: "elitebook" });
    const movedId = String(moved.body.movedThreadId);
    expect([moved.body.result, moved.body.to, movedId]).toEqual(["moved", "elitebook", expect.stringMatching(/^thread:import:fake-finished-/)]);
    const after = await until((d) => !d.cards.some((c) => c.id === "fake-finished") && d.cards.some((c) => c.id === movedId));
    expect(after.cards.find((c) => c.id === movedId)).toMatchObject({ machine: "elitebook", lines: ["picked up on elitebook.", "The uncommitted work came along."] });
  });

  test("a move T3 refuses says why, and moves nothing", async () => {
    const res = await post("/v1/threads/elitebook-fake-bench/move", { to: "fake T3" });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("This thread's machine has no link to fake T3.");
    expect((await post("/v1/threads/elitebook-fake-bench/move", { to: "nowhere" })).status).toBe(404);
  });
});
