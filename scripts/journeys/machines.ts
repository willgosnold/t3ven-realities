// Machines: one deck from two T3 servers, with everything a card on bob gets. The fake T3 the app
// pairs with stands in for bob, and a second fake (--machine elitebook) for a laptop bob links to.
// bob's pocket service lists the link and mints a one-time credential; the app redeems it at the
// laptop and connects there itself. The digest service and the notifier on bob do the same with
// their own read-only sessions. Every card names its machine, one machine or two. The laptop's card
// leads with its digest. `Merge it` on it lands on the laptop and nowhere else, and its stop
// notifies, naming the laptop. The laptop shut: its card leaves and the phone says since when.
// Opened again: the card comes back with no input.
//
// machines-move: T3 moves the laptop's thread to bob. The deck holds one card for it throughout:
// never the copy left on the laptop beside the thread on bob.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Driver, Journey } from "../lib/journey.ts";
import { repoRoot } from "../lib/tag.ts";

const LOGIN = "you@example.com";
const LAPTOP_CARD = /^\d\/3 +done[^\n]*elitebook[^\n]*\n[\s\S]*rig: bench the new kernel/;
/** The laptop's card leading with the digest the service on bob wrote from the laptop's turn. */
const LAPTOP_DIGEST = /elitebook[^\n]*\n[\s\S]*rig: bench the new kernel[\s\S]*\nThe new kernel is 4% faster than the old\nNo test regressed in the 212 that ran\n/;
const BENCH = /bench the new kernel/;

/** Swipes back to the first card, then along the deck until `re` is on the glasses. */
async function swipeTo(j: Driver, re: RegExp) {
  for (let i = 0; i < 4 && !(await j.see(/^1\//, 500).then(() => true, () => false)); i++) await j.press("up");
  for (let i = 0; i < 4; i++) {
    if (await j.see(re, 1500).then(() => true, () => false)) return;
    await j.press("down");
  }
  await j.see(re);
}

/** How many cards on Now match `re`, counted by swiping the whole deck. */
async function cardsMatching(j: Driver, re: RegExp): Promise<number> {
  await swipeTo(j, /^1\//);
  const total = Number(/^1\/(\d+)/.exec(j.screen())![1]);
  let n = 0;
  for (let i = 0; i < total; i++, await j.press("down")) if (re.test(j.screen())) n++;
  j.note(`= ${n} of ${total} cards match ${re}`);
  return n;
}

/** The base card's menu, then Working. */
async function openWorking(j: Driver) {
  for (let i = 0; i < 5 && /^\d+\//.test(j.screen()); i++) await j.press("down");
  await j.press("click");
  await j.choose(/^Working$/);
}

/** A second fake T3 on its own port, which bob's fake now links to. */
async function laptopJoins(j: Driver): Promise<{ port: string; args: string[] }> {
  const port = String(20_000 + Math.floor(Math.random() * 20_000));
  const args = ["scripts/fake-t3.ts", "laptop", "--machine", "elitebook", "--port", port];
  j.background("laptop", args, {});
  await j.logged("laptop", /fake T3 \(laptop\) on/);
  writeFileSync(j.linksFile(), JSON.stringify([{ id: "env-elitebook", label: "elitebook", urls: [`http://127.0.0.1:${port}`] }]));
  j.note(`> bob links to elitebook at http://127.0.0.1:${port}`);
  // A cold start asks bob which machines it links to, as every wake does.
  await j.reload();
  await j.server(/machines: a credential for env-elitebook/);
  await j.logged("laptop", /pair accepted for T3ven/);
  return { port, args };
}

/** The notifier on bob, as the unit runs it, with its own session for the links; polls come with the operator's login. */
function notifier(j: Driver) {
  const port = String(20_000 + Math.floor(Math.random() * 20_000));
  const tailnet = join(repoRoot, ".sim", "machines-notify-tailnet.json");
  mkdirSync(join(repoRoot, ".sim"), { recursive: true });
  writeFileSync(tailnet, JSON.stringify({ login: LOGIN }));
  // A session kept by an earlier run names a laptop port that is gone.
  rmSync(join(repoRoot, ".sim", "notify-machines.json"), { force: true });
  j.background("notify", ["scripts/notify-watch.ts"], {
    T3VEN_TAILNET_FILE: tailnet,
    VITE_T3_ORIGIN: j.fakeOrigin(),
    VITE_T3_TOKEN: "fake",
    T3VEN_HUB_TOKEN: "fake",
    T3VEN_MACHINES_REFRESH_MS: "3000",
    NOTIFY_MACHINES_FILE: join(repoRoot, ".sim", "notify-machines.json"),
    NOTIFY_PORT: port,
    T3VEN_NOTIFY_ALL: "1",
    NTFY_TOPIC: "",
  });
  return async () => {
    const r = await fetch(`http://127.0.0.1:${port}/even/notify`, { method: "POST", headers: { "tailscale-user-login": LOGIN }, body: JSON.stringify({ receivedIds: [] }) });
    const body = (await r.json()) as { notification: { available: boolean; title?: string; description?: string } };
    j.note(`= poll -> ${JSON.stringify(body)}`);
    return body.notification;
  };
}

function machines(surface: "pocket" | "simulator"): Journey {
  const pocket = surface === "pocket";
  const phone = async (j: Driver, re: RegExp, shot: string) => {
    if (pocket) await j.tapPhone("Settings");
    await j.seePhone(re, 45_000);
    if (pocket) await j.revealPhone("Machines");
    await j.phoneShot(shot);
    if (pocket) await j.tapPhone("Back to the HUD");
  };
  return {
    feature: "machines",
    surface,
    scenario: "finished",
    query: "dev=0&rest=never",
    tailnet: LOGIN,
    digest: "stub",
    async run(j) {
      await j.see(/^1\/2 +done[^\n]*fake T3[\s\S]*api: fix the oauth/);
      await j.shot("one-machine-named");
      const poll = notifier(j);
      await j.logged("notify", /Even poll at/);
      const laptop = await laptopJoins(j);
      await j.logged("notify", /machines: paired with elitebook/, 20_000);
      await j.see(/^\d\/3 +done[^\n]*fake T3[^\n]*\n/, 20_000);
      await j.shot("two-machines-bob-card");
      await swipeTo(j, LAPTOP_CARD);
      await j.see(LAPTOP_DIGEST, 20_000);
      await j.shot("two-machines-laptop-card-digest");
      await phone(j, /Machines[\s\S]*fake T3[\s\S]*Live[\s\S]*elitebook[\s\S]*Connected/i, "machines-connected");

      await j.see(LAPTOP_CARD);
      await j.press("click");
      await j.choose(/^Merge it$/);
      await j.logged("laptop", /message to bench the new kernel: "Merge it"/);
      await j.never(/message to/, 2000);
      await j.saw(/Started|Steered/);
      await j.logged("notify", /even-outbox.*bench the new kernel  elitebook/, 30_000);
      const card = await poll();
      if (!card.available || !/^\+ rig: bench the new kernel  elitebook$/.test(card.title ?? "")) throw new Error(`expected the laptop's card naming elitebook, got ${JSON.stringify(card)}`);

      await j.stop("laptop");
      await j.see(/^\d\/2 +done/, 45_000);
      await j.gone(BENCH);
      await j.shot("laptop-asleep-deck");
      await phone(j, /elitebook[\s\S]*Asleep since \d/, "machines-asleep");

      j.background("laptop", laptop.args, {});
      await j.see(/^\d\/3 +done/, 45_000);
      await swipeTo(j, LAPTOP_CARD);
      await j.shot("laptop-back");
      await phone(j, /elitebook[\s\S]*Connected/, "machines-back");
    },
  };
}

function machinesMove(surface: "pocket" | "simulator"): Journey {
  return {
    feature: "machines",
    surface,
    scenario: "finished",
    query: "dev=0&rest=never",
    tailnet: LOGIN,
    digest: "stub",
    async run(j) {
      await j.see(/^1\/2 +done/);
      const laptop = await laptopJoins(j);
      await swipeTo(j, LAPTOP_CARD);
      await j.shot("move-before");
      j.note("> T3 moves the laptop's thread to bob");
      const moved = fetch(`http://127.0.0.1:${laptop.port}/fake/move?thread=elitebook-fake-bench&to=${encodeURIComponent(j.fakeOrigin())}&env=env-bob`, { method: "POST" });
      // One card at most for the thread at every moment: the copy on the laptop and the thread on bob never both.
      for (const end = Date.now() + 2500; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) if (/^\d\/4/.test(j.screen())) throw new Error(`two cards for one thread: ${j.screen()}`);
      j.note("= the deck never held four cards while the thread moved");
      await moved;
      await j.logged("laptop", /move bench the new kernel: departed as thread:import:/);
      // The thread works on bob now: Working lists it once, naming bob.
      await openWorking(j);
      await j.see(/bench the new kernel[^\n]*\[fake T3\]/, 10_000);
      await j.shot("move-continuation-working");
      await j.press("double_click", "double_click");
      // Back on Now when the continuation stops: three cards again, the moved one on bob.
      await j.see(/^(3 waiting|\d\/3 )/, 30_000);
      await swipeTo(j, /fake T3[^\n]*\n[\s\S]*api: bench the new kernel/);
      await j.shot("move-after-on-bob");
      if ((await cardsMatching(j, BENCH)) !== 1) throw new Error("the moved thread is not exactly one card");
    },
  };
}

export const machinesSim = machines("simulator");
export const machinesPocket = machines("pocket");
export const machinesMoveSim = machinesMove("simulator");
export const machinesMovePocket = machinesMove("pocket");
