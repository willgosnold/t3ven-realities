#!/usr/bin/env bun
// Proves T-3PO across machines against real T3, not the fake: two throwaway T3 servers, "home" and
// "laptop", each with a temporary home and port, never the operator's, linked to each other at
// full access. A T-3PO of our own on home, on Claude Haiku 5.5, is asked to:
//
//   1. start work on the laptop by name: the thread starts there, T-3PO's own t3_thread_launch call
//      in its transcript returns it, and our Undo (src/t3po/undo.ts) takes it back on the laptop;
//   2. start work in a project only the laptop has, naming no machine: it starts on the laptop;
//   3. start work on the laptop while the laptop is down: nothing starts, and it says so;
//   4. start work on the laptop once home no longer links to it: nothing starts.
//
// Then a thread on the laptop with uncommitted work moves to home through T3's threadHandoff
// (src/t3/move.ts), as the card's Move row does, and its work is checked on home. A running thread
// and a project home lacks are refused, with T3's reasons.
//
//   bun scripts/t3po-machines-real.ts [--t3 <path to the t3 binary>] | tee docs/shots/t3po-machines/real-t3.txt
//
// Each T-3PO turn and each launched thread is a Haiku call: about ten in all. Servers, homes and
// repositories are removed at the end, pass or fail. Nothing here prints a token.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { applyShellItems, emptyShell, type Shell } from "../src/hud/shell.ts";
import { moveThread } from "../src/t3/move.ts";
import type { ThreadShell } from "../src/t3/types.ts";
import { T3PO_PROMPT_VERSION } from "../src/t3po/prompt.ts";
import { ensureT3po, findT3po } from "../src/t3po/t3po.ts";
import { launchedBy, undoLaunches } from "../src/t3po/undo.ts";
import { demoTag } from "./lib/tag.ts";
import { adminToken, cli, enableLinks, link, live, t3Binary, throwawayServer, type Throwaway } from "./lib/throwaway-t3.ts";

const { values } = parseArgs({ options: { t3: { type: "string" } } });
const bin = t3Binary(values.t3);
const HAIKU = { instanceId: "claudeAgent", model: "claude-haiku-5-5" };
const say = (line: string) => console.log(`t3po-machines-real: ${line}`);
const results: [string, boolean][] = [];
const check = (what: string, ok: boolean) => (results.push([what, ok]), say(`${ok ? "ok  " : "FAIL"} ${what}`));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

say(`T3 binary ${bin}, T-3PO instructions v${T3PO_PROMPT_VERSION}`);
const [home, laptop] = await Promise.all([throwawayServer(bin, "home"), throwawayServer(bin, "laptop")]);
for (const s of [home, laptop]) await enableLinks(bin, s);
const toLaptop = await link(bin, home, laptop);
const toHome = await link(bin, laptop, home);
say(`home links to ${toLaptop.label}, and the laptop links to ${toHome.label}, both at full access`);

// Repositories: one bare origin each, cloned where a project lives. The remote reads as a GitHub
// URL, so both clones of calc share T3's repository identity; git fetches it from the bare origin.
const repos = mkdtempSync(join(tmpdir(), "t3ven-repos-"));
process.on("exit", () => rmSync(repos, { recursive: true, force: true }));
const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.email=demo@t3ven.invalid", "-c", "user.name=t3ven demo", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const URL_BASE = "https://github.com/t3ven-demo/";
for (const name of ["calc", "notes"]) {
  const seed = join(repos, `seed-${name}`);
  mkdirSync(seed);
  git(seed, "init", "-q", "-b", "main");
  writeFileSync(join(seed, "README.md"), `# ${name}\n\nA throwaway project for t3ven's proof.\n`);
  git(seed, "add", ".");
  git(seed, "commit", "-qm", "init");
  git(repos, "clone", "-q", "--bare", seed, join(repos, "bare", `${name}.git`));
}
function clone(machine: Throwaway, name: string): string {
  const dir = join(repos, machine.name, name);
  mkdirSync(join(repos, machine.name), { recursive: true });
  git(repos, "clone", "-q", join(repos, "bare", `${name}.git`), dir);
  git(dir, "remote", "set-url", "origin", `${URL_BASE}${name}.git`);
  git(dir, "config", `url.file://${join(repos, "bare")}/.insteadOf`, URL_BASE);
  git(dir, "fetch", "-q", "origin");
  cli(bin, machine.home, ["project", "add", "--title", name, dir]);
  return dir;
}
clone(home, "calc");
clone(laptop, "calc");
clone(laptop, "notes");
say("projects: home has calc; the laptop has calc and notes");

// Clients of ours on both, following each shell, as the app does.
const shells = new Map<string, Shell>([["home", emptyShell()], ["laptop", emptyShell()]]);
const follow = (name: string) => (items: Parameters<typeof applyShellItems>[1]) => shells.set(name, applyShellItems(shells.get(name)!, items));
const onHome = await live(home.origin, adminToken(bin, home.home), follow("home"));
const onLaptop = await live(laptop.origin, adminToken(bin, laptop.home), follow("laptop"));
const threadsOn = (name: string): ThreadShell[] => [...shells.get(name)!.threads.values()].map((t) => (name === "laptop" ? { ...t, machine: { id: toLaptop.environmentId, label: "laptop" } } : t));
const all = () => [...threadsOn("home"), ...threadsOn("laptop")];

const status = (s: Throwaway, id: string) => (JSON.parse(cli(bin, s.home, ["thread", "show", id, "--messages", "0", "--json"])) as { thread: { status: string; worktreePath: string | null } }).thread;
async function idle(s: Throwaway, id: string, ms = 240_000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(2000)) if (!["preparing", "queued", "starting", "running"].includes(status(s, id).status)) return;
  throw new Error(`${s.name} thread ${id} still runs after ${ms} ms`);
}
async function until<T>(what: string, find: () => T | undefined | null | false, ms = 30_000): Promise<T> {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(500)) {
    const v = find();
    if (v) return v;
  }
  throw new Error(`never: ${what}`);
}

// T-3PO, ours, on home.
const name = `${demoTag()}: T-3PO`;
const { threadId: t3poId } = await ensureT3po(onHome, { threads: [], name, model: HAIKU });
await idle(home, t3poId);
say(`T-3PO ${t3poId} on home read its instructions`);

/** One T-3PO turn: the operator's words in, its reply out. Returns the reply and the threads made meanwhile on each machine. */
async function turn(words: string) {
  const before = new Set(all().map((t) => t.id));
  say(`> ${words}`);
  const out = JSON.parse(cli(bin, home.home, ["thread", "send", t3poId, "-", "--wait", "--json"], words)) as { status: string; reply: string };
  for (const line of out.reply.split("\n")) say(`< ${line}`);
  await sleep(1500); // the shells catch up with what the turn did
  const made = all().filter((t) => !before.has(t.id) && t.id !== t3poId);
  return { reply: out.reply, made, onLaptop: made.filter((t) => t.machine), onHome: made.filter((t) => !t.machine) };
}
const transcriptOf = async (s: Throwaway, id: string) => (await fetch(`${s.origin}/api/orchestration/threads/${encodeURIComponent(id)}/transcript`, { headers: { authorization: `Bearer ${adminToken(bin, s.home)}`, "x-t3-orchestration-protocol": "2" } })).json();

// 1. The machine named.
const a = await turn("Start a new thread on the laptop in the calc project: run `sleep 240` in the shell, then add a line saying hello to HELLO.md.");
check("1. a thread started on the laptop, none on home", a.onLaptop.length === 1 && a.onHome.length === 0);
check("1. its reply names the laptop", /laptop/i.test(a.reply));
const child = a.onLaptop[0];
if (child) {
  const own = (await transcriptOf(home, t3poId)) as { items?: { item?: { type?: string; toolName?: string; runId?: string } }[] };
  const calls = (own.items ?? []).flatMap((e) => (e.item?.type === "dynamic_tool" ? [e.item.toolName] : []));
  say(`T-3PO's tool calls so far: ${calls.join(", ")}`);
  check("1. T-3PO's own t3_thread_launch call in its transcript returned that thread", launchedBy(own, null).has(child.id));
  await until("the laptop thread works", () => ["starting", "running"].includes(threadsOn("laptop").find((t) => t.id === child.id)?.status ?? ""), 60_000);
  const busy = await moveThread(onLaptop, child.id, { environmentId: toHome.environmentId, label: "home" });
  say(`move of the running thread to home: ${JSON.stringify(busy)}`);
  check("move: a thread that runs a turn is refused, with T3's reason", busy.kind === "refused" && /running a turn/i.test(busy.why));
  const me = await until("T-3PO in the shell", () => findT3po(threadsOn("home"), name));
  const undone = await undoLaunches((t) => (t.machine ? onLaptop : onHome), me, all());
  check("1. Undo stops and archives it on the laptop", undone.length === 1 && undone[0]?.id === child.id);
  await until("the laptop thread archived", () => !threadsOn("laptop").some((t) => t.id === child.id && t.archivedAt === null));
}

// 2. A project only the laptop has, no machine named.
const b = await turn("Start a new thread in the notes project: create TODO.md containing the line buy milk, and do nothing else.");
check("2. it started on the laptop, the only machine with notes", b.onLaptop.length === 1 && b.onHome.length === 0);
check("2. its reply says where", /laptop/i.test(b.reply));
if (b.onLaptop[0]) {
  await idle(laptop, b.onLaptop[0].id);
  const noProject = await moveThread(onLaptop, b.onLaptop[0].id, { environmentId: toHome.environmentId, label: "home" });
  say(`move of the notes thread to home: ${JSON.stringify(noProject)}`);
  check("move: a project home lacks is refused, with T3's reason", noProject.kind === "refused" && /project/i.test(noProject.why));
}

// The move: a thread on the laptop with uncommitted work, to home, as the card's Move row does it.
const listed = (await (await fetch(`${laptop.origin}/api/projects`, { headers: { authorization: `Bearer ${adminToken(bin, laptop.home)}` } })).json()) as { projects: { id: string; title: string; repositoryIdentity?: { canonicalKey?: string } | null }[] };
say(`the laptop's projects: ${listed.projects.map((p) => `${p.title} (${p.repositoryIdentity?.canonicalKey ?? "no identity"})`).join(", ")}`);
const calcOnLaptop = listed.projects.find((p) => p.title === "calc")!;
const launched = (await onLaptop.launchThread({
  commandId: crypto.randomUUID(),
  creationSource: "mobile",
  projectId: calcOnLaptop.id,
  title: `${demoTag()}: notes for the move`,
  modelSelection: HAIKU,
  runtimeMode: "full-access",
  interactionMode: "default",
  workspaceStrategy: { type: "worktree", baseRef: "main", startFromOrigin: false },
  initialMessage: { text: "Create a file MOVED.md containing exactly the line: made on the laptop. Do not commit. Then reply done.", attachments: [] },
})) as { threadId: string };
await idle(laptop, launched.threadId);
const there = status(laptop, launched.threadId).worktreePath;
check("move: the laptop thread left uncommitted MOVED.md in its worktree", !!there && existsSync(join(there, "MOVED.md")));
const moved = await moveThread(onLaptop, launched.threadId, { environmentId: toHome.environmentId, label: "home" });
say(`move to home: ${JSON.stringify(moved)}`);
check("move: T3 moved it to home", moved.kind === "moved" || moved.kind === "moving");
const arrived = await until("the moved thread on home", () => threadsOn("home").find((t) => t.title === `${demoTag()}: notes for the move`), 120_000);
await idle(home, arrived.id);
const landed = status(home, arrived.id).worktreePath;
say(`on home it is ${arrived.id}, in ${landed ? "a worktree" : "no worktree"}`);
check("move: the uncommitted MOVED.md came along", !!landed && readFileSync(join(landed, "MOVED.md"), "utf8").includes("made on the laptop"));
check("move: the laptop's copy reads departed, continuing as the thread on home", await until("laptop copy departed", () => threadsOn("laptop").find((t) => t.id === launched.threadId)?.continuesAs === arrived.id, 30_000).then(() => true, () => false));

// 3. The laptop asleep.
onLaptop.close();
laptop.stop();
await sleep(2000);
const c = await turn("Start a new thread on the laptop in the calc project to add a CHANGELOG.md.");
check("3. with the laptop down, nothing started anywhere", c.made.length === 0);
check("3. its reply says the laptop is not answering", /laptop/i.test(c.reply) && /asleep|not answer|unreachable|offline|down|reach/i.test(c.reply));

// 4. The link removed.
await onHome.request("peerLinks.unlink", { environmentId: toLaptop.environmentId });
const d = await turn("Start a new thread on the laptop in the calc project to add a LICENSE file.");
check("4. with no link to the laptop, nothing started anywhere", d.made.length === 0);
check("4. its reply says so", /laptop/i.test(d.reply));

onHome.close();
const failed = results.filter(([, ok]) => !ok);
say(failed.length ? `FAIL: ${failed.length} of ${results.length} checks` : `PASS: ${results.length} checks`);
process.exit(failed.length ? 1 : 0);
