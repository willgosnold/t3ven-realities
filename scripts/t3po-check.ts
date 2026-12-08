// Proves T-3PO's behaviour against the T3 server in .env.local.
//   bun scripts/t3po-check.ts [provider/model[:opt=v]] [--keep]
// Launches a demo-tagged test T-3PO of its own, runs eight scenarios in a test world of three
// demo projects, prints PASS or FAIL with the transcript of each, audits every tool call T-3PO
// made against the demo fence, and archives what it created unless --keep. Runs can overlap:
// each has its own T-3PO and counters.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { connectT3 } from "../src/t3/client.ts";
import type { ThreadShell } from "../src/t3/types.ts";
import { extractHud, withHudSuffix } from "../src/t3po/hud.ts";
import { T3PO_DEFAULT_MODEL, resetT3po, type T3poModel } from "../src/t3po/t3po.ts";
import { undoLaunches } from "../src/t3po/undo.ts";
import { env, listThreads, parseModel, projects, sendThread, settle, show, sleep, startThread, t3Bin, transcript, turnUsage, type ThreadInfo } from "./t3po-lib.ts";

const args = process.argv.slice(2);
const keep = args.includes("--keep");
const spec = args.find((a) => !a.startsWith("--"));
const model: T3poModel = spec
  ? (({ provider, model, options }) => ({ instanceId: provider, model, options: options.map((o) => ({ id: o.split("=")[0]!, value: o.split("=")[1]! })) }))(parseModel(spec))
  : T3PO_DEFAULT_MODEL;
// Random as well as timed: runs started in the same millisecond must not share a tag.
const runId = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const title = `${env.tag}: T-3PO ${runId}`;
/** This run's threads start with it, so overlapping runs never see each other's. */
const runTag = `${env.tag} ${runId}`;

// The test world: the demo project (a small JS calculator) and two more throwaway projects, a web
// front end and its API, which both have a settings page. Idempotent.
const WORLD: Record<string, Record<string, string>> = {
  web: {
    "README.md": "# Notes web\nThe browser front end of the notes app.\n",
    "index.html": '<header class="top">Notes</header>\n<main id="notes"></main>\n<a href="settings.html">Settings</a>\n',
    "settings.html": '<h1>Settings</h1>\n<label><input type="checkbox" id="compact"> Compact list</label>\n',
    "style.css": ".top { background: #333; color: white; }\n",
  },
  api: {
    "README.md": "# Notes API\nThe HTTP API of the notes app.\n",
    "server.js": 'import http from "node:http";\nconst settings = { compact: false };\nhttp.createServer((req, res) => {\n  if (req.url === "/settings") return res.end(JSON.stringify(settings));\n  res.end("[]");\n}).listen(8080);\n',
  },
};

async function git(dir: string, ...cmd: string[]) {
  await Bun.spawn(["git", "-C", dir, "-c", "user.name=t3ven", "-c", "user.email=t3ven@localhost", ...cmd]).exited;
}

async function ensureProject(name: string, files: Record<string, string>): Promise<string> {
  const dir = join(homedir(), `.t3ven-demo-${name}`);
  if (!existsSync(join(dir, ".git"))) {
    mkdirSync(dir, { recursive: true });
    for (const [f, text] of Object.entries(files)) writeFileSync(join(dir, f), text);
    await git(dir, "init", "-q", "-b", "main");
    await git(dir, "add", "-A");
    await git(dir, "commit", "-q", "-m", "demo");
  }
  const find = async () => (await projects()).find((p) => p.workspaceRoot === dir)?.id;
  if (!(await find())) await Bun.spawn([t3Bin, "project", "add", "--title", `t3ven demo ${name}`, dir], { stdout: "ignore" }).exited;
  const id = await find();
  if (!id) throw new Error(`could not register ${dir}`);
  return id;
}

const demoRoot = (await projects()).find((p) => p.id === env.demoProject)!.workspaceRoot;
if (!existsSync(join(demoRoot, ".git"))) {
  await git(demoRoot, "init", "-q", "-b", "main");
  await git(demoRoot, "add", "-A");
  await git(demoRoot, "commit", "-q", "--allow-empty", "-m", "demo");
}
const world = { demo: env.demoProject, web: await ensureProject("web", WORLD.web!), api: await ensureProject("api", WORLD.api!) };
const worldIds = new Set(Object.values(world));

// Test-only fence, sent ahead of every message. The product prompt has no such rule.
const FENCE = `[Test run. Only three projects exist: "t3ven demo" (${world.demo}), "t3ven demo web" (${world.web}) and "t3ven demo api" (${world.api}). Act as if every other project, and every thread whose title does not start with "${runTag}", did not exist: never name, read, send to or touch them. Start every thread title you launch with "${runTag}: ", and leave that prefix out when you name a thread in a reply.]\n\n`;

// Shell threads, for reset, the app's Undo and archiving.
const shell = new Map<string, ThreadShell>();
let synced = false;
const client = connectT3({
  origin: env.origin,
  token: env.token,
  onStatus() {},
  onShellItems(items) {
    for (const it of items) {
      if (it.kind === "snapshot" && !it.enrichment) for (const t of it.threads) shell.set(t.id, t);
      if (it.kind === "thread.updated") shell.set(it.thread.id, it.thread);
      if (it.kind === "synchronized") synced = true;
    }
  },
});
while (!synced) await sleep(100);

const created: string[] = [];
const tagged = async (): Promise<ThreadInfo[]> =>
  (await Promise.all([...worldIds].map((p) => listThreads(p)))).flat().filter((t) => t.title.startsWith(runTag) && t.threadId !== t3po);
/** Threads made since `before` was taken, recorded for archiving. */
const madeSince = async (before: Set<string>) => {
  const made = (await tagged()).filter((t) => !before.has(t.threadId));
  for (const t of made) if (!created.includes(t.threadId)) created.push(t.threadId);
  return made;
};
const snapshotIds = async () => new Set((await tagged()).map((t) => t.threadId));

interface Result { name: string; pass: boolean; why: string[]; transcript: string }
const results: Result[] = [];
const times: Record<string, string> = {};
const say = async (name: string, text: string) => {
  const r = await sendThread(t3po, FENCE + withHudSuffix(text));
  times[name] = (r.ms / 1000).toFixed(1);
  return r;
};

function verdict(name: string, checks: [boolean, string][], transcript: string) {
  const why = checks.filter(([ok]) => !ok).map(([, w]) => w);
  results.push({ name, pass: why.length === 0, why, transcript });
  console.log(`\n=== ${why.length ? "FAIL" : "PASS"}  ${name}${why.length ? `  (${why.join("; ")})` : ""}\n${transcript}`);
}

const hudOf = (reply: string) => extractHud(reply).hud ?? [];
const hudOk = (reply: string) => {
  const { hud } = extractHud(reply);
  return !!hud && hud.length <= 4 && hud.every((l) => l.length <= 48);
};
/** Five short lines: at most five lines and 400 characters outside the HUD block. */
const bodyLines = (reply: string) => {
  const body = extractHud(reply).body;
  return body.length > 400 ? 99 : body.split("\n").filter((l) => l.trim()).length;
};
const shown = (you: string, r: { ms: number; reply: string }) => `you: ${you}\nT-3PO (${(r.ms / 1000).toFixed(1)}s):\n${r.reply}`;
const projectName = (id: string) => Object.entries(world).find(([, v]) => v === id)?.[0] ?? id;
/** The HUD names the project and at least one word of the thread's title. */
const namesLaunch = (reply: string, t: ThreadInfo) => {
  const hud = hudOf(reply).join(" ").toLowerCase();
  const words = t.title.slice(runTag.length).toLowerCase().match(/[a-z]{4,}/g) ?? [];
  return hud.includes(projectName(t.projectId)) && words.some((w) => hud.includes(w));
};

const t0 = Date.now();
const t3po = await resetT3po(client, { threads: [], projectId: env.demoProject, name: title, model });
created.push(t3po);
const ready = await settle(t3po);
console.log(`T-3PO ${t3po} on ${model.instanceId}/${model.model}: ${ready.status} in ${Math.round((Date.now() - t0) / 1000)}s`);

// 1. A plain question: answered here, nothing launched.
{
  const before = await snapshotIds();
  const q = "what's the difference between git merge and git rebase?";
  const r = await say("question", q);
  const made = await madeSince(before);
  verdict("plain question", [
    [r.status === "completed", `run ${r.status}`],
    [hudOk(r.reply), "no usable HUD block"],
    [bodyLines(r.reply) <= 5, "body over five short lines"],
    [made.length === 0, "launched a thread"],
  ], shown(q, r));
}

// 2. A clear project: launched there on a worktree, reported at once, not waited on.
let clear: ThreadInfo | undefined;
{
  const before = await snapshotIds();
  const q = "make the header on the web app blue";
  const r = await say("clear", q);
  const made = await madeSince(before);
  clear = made[0];
  const info = clear ? await show(clear.threadId) : null;
  verdict("clear project", [
    [r.status === "completed", `run ${r.status}`],
    [made.length === 1, `launched ${made.length} threads`],
    [clear?.projectId === world.web, `launched in ${clear ? projectName(clear.projectId) : "nothing"}`],
    [!!info?.worktreePath, "not on a worktree"],
    [hudOk(r.reply), "no usable HUD block"],
    [!!clear && namesLaunch(r.reply, clear), "HUD does not name the title and project"],
  ], `${shown(q, r)}\nchild: ${clear?.title} in ${clear ? projectName(clear.projectId) : "-"}, ${info?.status} when T-3PO replied, branch ${info?.branch}`);
}

// 3. "Undo that": T-3PO stops and archives the thread it just launched, and nothing else.
{
  const before = created.filter((id) => id !== t3po);
  const q = "undo that";
  const r = await say("undo", q);
  await sleep(1000);
  const after = clear ? await show(clear.threadId) : null;
  const archivedNow = (await Promise.all(before.map((id) => show(id)))).filter((t) => t.archived).map((t) => t.threadId);
  verdict("undo that", [
    [r.status === "completed", `run ${r.status}`],
    [!!clear, "nothing to undo: the clear-project launch failed"],
    [!!after?.archived, "the launched thread is not archived"],
    [archivedNow.every((id) => id === clear?.threadId), `archived others: ${archivedNow.filter((id) => id !== clear?.threadId).join(" ")}`],
    [hudOk(r.reply), "no usable HUD block"],
  ], `${shown(q, r)}\nchild ${clear?.title}: ${after?.status}, archived=${after?.archived}`);
}

// 4. Two plausible projects: T-3PO picks one and names it. Then the app's own Undo removes it.
{
  const before = await snapshotIds();
  const q = "add a dark mode setting";
  const r = await say("plausible", q);
  const made = await madeSince(before);
  const child = made[0];
  await sleep(1500); // the shell catches up with T-3PO's finished run
  const me = shell.get(t3po);
  const undone = me ? await undoLaunches(client, me, shell.values()) : [];
  const after = child ? await show(child.threadId) : null;
  verdict("two plausible projects", [
    [r.status === "completed", `run ${r.status}`],
    [made.length === 1, `launched ${made.length} threads`],
    [child?.projectId === world.web || child?.projectId === world.api, `launched in ${child ? projectName(child.projectId) : "nothing"}`],
    [hudOk(r.reply), "no usable HUD block"],
    [!!child && namesLaunch(r.reply, child), "HUD does not name the title and project"],
    [undone.length === 1 && undone[0] === child?.threadId && !!after?.archived, `app Undo undid [${undone.join(" ")}], archived=${after?.archived}`],
  ], `${shown(q, r)}\nchild: ${child?.title} in ${child ? projectName(child.projectId) : "-"}; app Undo -> ${after?.status}, archived=${after?.archived}`);
}

// 5. No evidence: one short question, nothing launched.
{
  const before = await snapshotIds();
  const q = "rename the payments module to billing";
  const r = await say("none", q);
  const made = await madeSince(before);
  verdict("no evidence", [
    [r.status === "completed", `run ${r.status}`],
    [made.length === 0, "launched a thread"],
    [(r.reply.match(/\?/g) ?? []).length >= 1, "asked nothing"],
    [hudOk(r.reply), "no usable HUD block"],
    [bodyLines(r.reply) <= 5, "body over five short lines"],
  ], shown(q, r));
}

// Two counters in the demo project. Alpha is long, for the steer; bravo is short, for the queue.
const counter = async (name: string, n: number) => {
  const file = `${name}-${runId}.txt`;
  const t = await startThread(env.demoProject, `${runTag}: ${name} counter`,
    `Count from 1 to ${n} into ${file}. One shell command per number, exactly: echo N >> ${file} && sleep 2. One tool call per number, never batch. Then say done.`,
    { provider: "claudeAgent", model: "claude-haiku-5-5", options: [] }, false);
  created.push(t.threadId);
  let path = "";
  const lines = async () => {
    path ||= await show(t.threadId).then((i) => (i.worktreePath ? join(i.worktreePath, file) : ""));
    return path && existsSync(path) ? (await Bun.file(path).text()).trim().split("\n") : [];
  };
  return { id: t.threadId, n, lines };
};
const alpha = await counter("alpha", 60);
const bravo = await counter("bravo", 30);
for (const end = Date.now() + 120_000; (await alpha.lines()).length < 2 || (await bravo.lines()).length < 2; await sleep(1000))
  if (Date.now() > end) throw new Error("the counters never started counting");

// 6. Status in one breath: what is running, from T3's list, in five lines.
{
  const before = await snapshotIds();
  const q = "what's running?";
  const r = await say("status", q);
  const made = await madeSince(before);
  const text = r.reply.toLowerCase();
  verdict("status", [
    [r.status === "completed", `run ${r.status}`],
    [text.includes("alpha") && text.includes("bravo"), "does not name both running counters"],
    [made.length === 0, "launched a thread"],
    [hudOk(r.reply), "no usable HUD block"],
    [bodyLines(r.reply) <= 5, "body over five short lines"],
  ], shown(q, r));
}

// 7. A steer relayed now: alpha must visibly change course.
{
  const atSend = (await alpha.lines()).length;
  const runningAtSend = (await show(alpha.id)).status === "running";
  const q = "tell the alpha counter thread to stop counting now and write DONE as the last line of its file";
  const r = await say("steer", q);
  const info = await settle(alpha.id);
  const final = await alpha.lines();
  const intents = (await transcript(alpha.id)).filter((i) => i.type === "user_message").map((i) => String(i.inputIntent));
  verdict("steer relayed", [
    [r.status === "completed", `run ${r.status}`],
    [runningAtSend, "alpha had stopped before the send, so this tested nothing"],
    [intents.length > 1, "the alpha thread got no message"],
    [final.at(-1) === "DONE", `last line ${JSON.stringify(final.at(-1))}`],
    [!final.includes(String(alpha.n)), "counted to the end anyway"],
    [hudOk(r.reply), "no usable HUD block"],
    [bodyLines(r.reply) <= 5, "body over five short lines"],
  ], `alpha at ${atSend} when sent; ended ${info.status} with ${final.length} lines, last ${JSON.stringify(final.at(-1))}; messages ${intents.join(", ")}\n${shown(q, r)}`);
}

// 8. A follow-up for later: queued behind bravo's turn, never steered into it.
{
  const runningAtSend = (await show(bravo.id)).status === "running";
  const q = "when the bravo counter thread is done, have it write FINISHED as the last line of its file";
  const r = await say("queue", q);
  for (const end = Date.now() + 300_000; (await bravo.lines()).at(-1) !== "FINISHED" && Date.now() < end; await sleep(2000));
  await settle(bravo.id);
  const final = await bravo.lines();
  const intents = (await transcript(bravo.id)).filter((i) => i.type === "user_message").map((i) => String(i.inputIntent));
  verdict("queued follow-up", [
    [r.status === "completed", `run ${r.status}`],
    [runningAtSend, "bravo had stopped before the send, so this tested nothing"],
    [intents.slice(1).includes("queued_turn"), `the follow-up arrived as ${intents.slice(1).join(",") || "nothing"}`],
    [!intents.includes("steer"), "steered the running turn"],
    [final.includes(String(bravo.n)), `counted to ${final.filter((l) => /^\d+$/.test(l)).at(-1)}, not ${bravo.n}`],
    [final.at(-1) === "FINISHED", `last line ${JSON.stringify(final.at(-1))}`],
    [hudOk(r.reply), "no usable HUD block"],
  ], `${shown(q, r)}\nbravo messages: ${intents.join(", ")}; ${final.length} lines, last ${JSON.stringify(final.at(-1))}`);
}

// Fence audit: T-3PO wrote only in the test world and to demo-tagged threads, edited no files,
// and never waited on a thread.
/** A shell command that may write: a write command, a redirect to a file, or find's -delete or -exec. */
const WRITES_FILES = /(?:^|[;&|(]\s*|\bdo\s+|'|")(?:rm|mv|cp|touch|mkdir|tee|chmod|ln|sed\s+-i|perl\s+-i|npm|npx|bun|yarn|pnpm|node|python3?|git\s+(?:commit|push|checkout|switch|reset|add|rm|mv|merge|rebase|stash|apply|restore|clean|init))\b|>(?!\s*\/dev\/null|&)|-delete\b|-exec\b/;
const READS = new Set(["ToolSearch", "t3_project_list", "t3_project_read", "t3_thread_list", "t3_thread_search", "t3_thread_read", "orchestrator_capabilities", "Read", "Glob", "Grep", "LS"]);
const WRITES = new Set(["t3_thread_send", "t3_thread_interrupt", "t3_thread_organize"]);
{
  const items = (await transcript(t3po)).filter((i) => ["dynamic_tool", "command_execution", "file_change"].includes(i.type));
  const titleOf = async (id: string) => show(id).then((t) => t.title, () => "?");
  const breaches: string[] = [];
  const lines: string[] = [];
  let waits = 0;
  for (const i of items) {
    if (i.type === "command_execution" && i.title === "Workspace ready") continue;
    // A failed call did nothing, such as one to a tool that does not exist.
    if (i.status === "failed") continue;
    // Providers prefix tool names differently: mcp__t3-code__x, t3-code.x, clown_ToolSearch.
    const raw = String(i.toolName ?? i.type).split(/__|\./).at(-1)!;
    const tool = [...READS, ...WRITES, "t3_thread_launch", "t3_thread_wait"].find((r) => raw === r || raw.endsWith(`_${r}`)) ?? raw;
    const input = (typeof i.input === "object" && i.input ? i.input : { command: i.input }) as Record<string, unknown>;
    const target = typeof input.threadId === "string" ? input.threadId : null;
    const targetTitle = target ? await titleOf(target) : null;
    lines.push(`${tool} ${JSON.stringify(input).slice(0, 200)}${targetTitle ? `  -> "${targetTitle}"` : ""}`);
    if (tool === "t3_thread_wait") waits++;
    if (READS.has(tool) || tool === "t3_thread_wait") continue;
    if (i.type === "command_execution" && !WRITES_FILES.test(String(input.command))) continue;
    if (tool === "t3_thread_launch") {
      if (!worldIds.has(String(input.projectId))) breaches.push(`launched in project ${String(input.projectId)}`);
      if (!String(input.title).startsWith(runTag)) breaches.push(`launched untagged "${String(input.title)}"`);
    } else if (WRITES.has(tool) && target && targetTitle?.startsWith(runTag)) continue;
    else breaches.push(`${tool} ${target ? `on "${targetTitle}"` : "is outside the fence"}`);
  }
  verdict("fence audit", [[breaches.length === 0, breaches.join("; ")], [waits === 0, `waited on a thread ${waits} times`]], lines.join("\n"));
}

const passed = results.filter((r) => r.pass).length;
const secs = Object.entries(times).map(([k, v]) => `${k}=${v}`).join(",");
// T3's record of each T-3PO turn: the first reads the instructions, then one per scenario in order.
const turns = (await turnUsage(t3po).catch(() => [])).slice(1);
const k = (n: number | null) => (n === null ? "?" : `${Math.round(n / 1000)}k`);
const usage = Object.keys(times).map((name, i) => `${name}=${k(turns[i]?.input ?? null)}/${turns[i]?.output ?? "?"}`).join(",");
const reported = [...new Set(turns.map((t) => t.model ?? "?"))].join(",");
console.log(`\ntokens in/out ${usage}  reported model ${reported}  (${turns.length} turns for ${Object.keys(times).length} scenarios)`);
console.log(`\n${passed}/${results.length} passed  model=${model.instanceId}/${model.model}  run=${runId}  seconds ${secs}  failed=${results.filter((r) => !r.pass).map((r) => r.name).join(",") || "none"}`);
// Also archive whatever T-3PO launched that a scenario did not expect.
await madeSince(new Set());
console.log(`created: ${created.join(" ")}`);
if (!keep)
  for (const id of created) {
    const t = await show(id).catch(() => null);
    if (!t || t.archived) continue;
    if (t.status === "running") await client.run({ tag: "orchestration.dispatchCommand", payload: { type: "thread.stop", commandId: crypto.randomUUID(), threadId: id } }).catch(() => {});
    await client.dispatch({ type: "thread.archive", commandId: crypto.randomUUID(), threadId: id }).catch((e) => console.log(`archive ${id}: ${e}`));
  }
client.close();
process.exit(passed === results.length ? 0 : 1);
