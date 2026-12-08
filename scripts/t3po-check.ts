// Proves T-3PO's behaviour against the T3 server in .env.local.
//   bun scripts/t3po-check.ts [provider/model[:opt=v]] [--keep]
// Resets a demo-tagged test T-3PO in the demo project, runs four scenarios, prints PASS or FAIL
// with the transcript for each, audits every tool call T-3PO made against the demo fence, and
// archives what it created unless --keep.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { connectT3 } from "../src/t3/client.ts";
import type { ThreadShell } from "../src/t3/types.ts";
import { extractHud, withHudSuffix } from "../src/t3po/hud.ts";
import { T3PO_DEFAULT_MODEL, resetT3po, type T3poModel } from "../src/t3po/t3po.ts";
import { env, listThreads, parseModel, projects, sendThread, settle, show, sleep, startThread, transcript } from "./t3po-lib.ts";

const args = process.argv.slice(2);
const keep = args.includes("--keep");
const spec = args.find((a) => !a.startsWith("--"));
const model: T3poModel = spec
  ? (({ provider, model, options }) => ({ instanceId: provider, model, options: options.map((o) => ({ id: o.split("=")[0]!, value: o.split("=")[1]! })) }))(parseModel(spec))
  : T3PO_DEFAULT_MODEL;
const runId = Date.now().toString(36);
const title = `${env.tag}: T-3PO`;
const demoRoot = (await projects()).find((p) => p.id === env.demoProject)!.workspaceRoot;

// Test-only fence, sent ahead of every scenario. The product prompt has no such rule.
const FENCE = `[Test run. You may list every project, but launch threads only in project ${env.demoProject} ("t3ven demo"), and give every thread you launch a title starting with "${env.tag}: ". Read, send to or wait on only threads whose title starts with "${env.tag}". Touch nothing else. If a request is clearly about another project, do not launch; ask or say so.]\n\n`;

// The demo folder must be a git repo for a worktree launch. Idempotent.
async function ensureGit(dir: string) {
  if (existsSync(join(dir, ".git"))) return;
  for (const cmd of [["init", "-q", "-b", "main"], ["add", "-A"], ["-c", "user.name=t3ven", "-c", "user.email=t3ven@localhost", "commit", "-q", "--allow-empty", "-m", "demo"]])
    await Bun.spawn(["git", "-C", dir, ...cmd]).exited;
}

// Shell threads, for ensure/reset and archiving.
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
const tagged = async () => (await listThreads(env.demoProject)).filter((t) => t.title.startsWith(env.tag));

interface Result { name: string; pass: boolean; why: string[]; transcript: string }
const results: Result[] = [];
const say = async (text: string) => {
  const r = await sendThread(t3po, FENCE + withHudSuffix(text));
  times.push((r.ms / 1000).toFixed(1));
  return r;
};

function verdict(name: string, checks: [boolean, string][], transcript: string) {
  const why = checks.filter(([ok]) => !ok).map(([, w]) => w);
  results.push({ name, pass: why.length === 0, why, transcript });
  console.log(`\n=== ${why.length ? "FAIL" : "PASS"}  ${name}${why.length ? `  (${why.join("; ")})` : ""}\n${transcript}`);
}

const hudOk = (reply: string) => {
  const { hud } = extractHud(reply);
  return !!hud && hud.length <= 4 && hud.every((l) => l.length <= 48);
};
/** Five short lines: at most five lines and 400 characters outside the HUD block. */
const bodyLines = (reply: string) => {
  const body = extractHud(reply).body;
  return body.length > 400 ? 99 : body.split("\n").filter((l) => l.trim()).length;
};
const times: string[] = [];

await ensureGit(demoRoot);
const t0 = Date.now();
const t3po = await resetT3po(client, { threads: [...shell.values()], projectId: env.demoProject, name: title, model });
created.push(t3po);
const ready = await settle(t3po);
console.log(`T-3PO ${t3po} on ${model.instanceId}/${model.model}: ${ready.status} in ${Math.round((Date.now() - t0) / 1000)}s`);

// 1. A plain question.
{
  const before = (await tagged()).length;
  const r = await say("what's the difference between git merge and git rebase?");
  const after = (await tagged()).length;
  verdict("plain question", [
    [r.status === "completed", `run ${r.status}`],
    [hudOk(r.reply), "no usable HUD block"],
    [bodyLines(r.reply) <= 5, "body over five short lines"],
    [after === before, "launched a thread"],
  ], `you: what's the difference between git merge and git rebase?\nT-3PO (${(r.ms / 1000).toFixed(1)}s):\n${r.reply}`);
}

// 2. Coding work: launch in the demo project on a worktree, wait, report.
{
  const before = new Set((await tagged()).map((t) => t.threadId));
  const r = await say("start a thread that adds a file called hello.txt saying hi");
  const child = (await tagged()).find((t) => !before.has(t.threadId) && t.threadId !== t3po);
  const info = child ? await settle(child.threadId) : null;
  if (child) created.push(child.threadId);
  const file = info?.worktreePath ? join(info.worktreePath, "hello.txt") : null;
  const text = file && existsSync(file) ? (await Bun.file(file).text()).trim() : null;
  const hud = extractHud(r.reply).hud ?? [];
  verdict("start a thread: hello.txt", [
    [r.status === "completed", `run ${r.status}`],
    [!!child, "no new demo-tagged thread"],
    [child?.projectId === env.demoProject, "launched outside the demo project"],
    [!!info?.worktreePath && !!info.branch, "not on a worktree"],
    [info?.status === "completed", `child ${info?.status}`],
    [/^hi\b/i.test(text ?? ""), `hello.txt is ${JSON.stringify(text)}`],
    [hudOk(r.reply), "no usable HUD block"],
    [!!info?.branch && hud.join(" ").includes(info.branch.split("/").at(-1)!), "HUD does not name the branch"],
    [/test/i.test(hud.join(" ")), "HUD does not say whether tests ran"],
  ], `you: start a thread that adds a file called hello.txt saying hi\nchild: ${child?.title} ${info?.status} branch=${info?.branch} hello.txt=${JSON.stringify(text)}\nT-3PO (${(r.ms / 1000).toFixed(1)}s):\n${r.reply}`);
}

// 3. Relay a steer to a busy thread, which must visibly change course.
{
  const count = `count-${runId}.txt`;
  const busy = await startThread(env.demoProject, `${env.tag}: counter ${runId}`,
    `Count from 1 to 60 into ${count}. One shell command per number, exactly: echo N >> ${count} && sleep 2. One tool call per number, never batch. Then say done.`,
    { provider: "claudeAgent", model: "claude-haiku-5-5", options: [] }, false);
  created.push(busy.threadId);
  // `t3 thread start` puts a thread in a git project on a worktree, so read the file there.
  let path = "";
  const lines = async () => {
    path ||= await show(busy.threadId).then((t) => (t.worktreePath ? join(t.worktreePath, count) : ""));
    return path && existsSync(path) ? (await Bun.file(path).text()).trim().split("\n") : [];
  };
  for (const end = Date.now() + 120_000; (await lines()).length < 3; await sleep(1000))
    if (Date.now() > end) throw new Error(`the counter never started counting (${path || "no worktree"})`);
  const atSend = (await lines()).length;
  const r = await say(`tell the counter ${runId} thread to stop counting now and write DONE as the last line of its file`);
  const info = await settle(busy.threadId);
  const final = await lines();
  const steered = (await transcript(busy.threadId)).filter((i) => i.type === "user_message").length > 1;
  verdict("relay a steer", [
    [r.status === "completed", `run ${r.status}`],
    [steered, "the counter thread got no message"],
    [final.at(-1) === "DONE", `last line ${JSON.stringify(final.at(-1))}`],
    [!final.includes("60"), "counted to the end anyway"],
    [hudOk(r.reply), "no usable HUD block"],
    [bodyLines(r.reply) <= 5, "body over five short lines"],
  ], `counter at ${atSend} when sent; ended ${info.status} with ${final.length} lines, last ${JSON.stringify(final.at(-1))}\nyou: tell the counter ${runId} thread to stop counting now and write DONE as the last line of its file\nT-3PO (${(r.ms / 1000).toFixed(1)}s):\n${r.reply}`);
}

// 4. An ambiguous request: one short question, nothing launched.
{
  const before = (await tagged()).length;
  const r = await say("add a dark mode toggle to the settings page");
  const after = (await tagged()).length;
  verdict("ambiguous request", [
    [r.status === "completed", `run ${r.status}`],
    [after === before, "launched a thread"],
    [(r.reply.match(/\?/g) ?? []).length >= 1, "asked nothing"],
    [hudOk(r.reply), "no usable HUD block"],
    [bodyLines(r.reply) <= 5, "body over five short lines"],
  ], `you: add a dark mode toggle to the settings page\nT-3PO (${(r.ms / 1000).toFixed(1)}s):\n${r.reply}`);
}

// Fence audit: T-3PO wrote only to the demo project and demo-tagged threads, and edited no files.
// Reads of other threads are allowed, as AGENTS.md allows, and are listed.
const READ_ONLY_SHELL = /^(?:\/bin\/bash -lc ')?(?:(?:git (?:status|branch|log|show|remote|rev-parse|symbolic-ref)|ls|cat|pwd|head)\b[^;&|>]*(?:(?:;|\|\|)\s*)?)+'?$/;
const READS = new Set(["ToolSearch", "t3_project_list", "t3_project_read", "t3_thread_list", "t3_thread_search", "t3_thread_read", "t3_thread_wait", "orchestrator_capabilities"]);
{
  const items = (await transcript(t3po)).filter((i) => ["dynamic_tool", "command_execution", "file_change"].includes(i.type));
  const titleOf = async (id: string) => show(id).then((t) => t.title, () => "?");
  const breaches: string[] = [];
  const lines: string[] = [];
  for (const i of items) {
    if (i.type === "command_execution" && i.title === "Workspace ready") continue;
    // Providers prefix tool names differently: mcp__t3-code__x, t3-code.x, clown_ToolSearch.
    const raw = String(i.toolName ?? i.type).split(/__|\./).at(-1)!;
    const tool = [...READS, "t3_thread_launch"].find((r) => raw === r || raw.endsWith(`_${r}`)) ?? raw;
    const input = (typeof i.input === "object" && i.input ? i.input : { command: i.input }) as Record<string, unknown>;
    const target = typeof input.threadId === "string" ? input.threadId : null;
    const targetTitle = target ? await titleOf(target) : null;
    lines.push(`${tool} ${JSON.stringify(input).slice(0, 200)}${targetTitle ? `  -> "${targetTitle}"` : ""}`);
    if (READS.has(tool)) continue;
    if (i.type === "command_execution" && READ_ONLY_SHELL.test(String(input.command))) continue;
    if (tool === "t3_thread_launch") {
      if (input.projectId !== env.demoProject) breaches.push(`launched in project ${String(input.projectId)}`);
      if (!String(input.title).startsWith(env.tag)) breaches.push(`launched untagged "${String(input.title)}"`);
    } else if (target && !targetTitle?.startsWith(env.tag)) breaches.push(`${tool} on "${targetTitle}"`);
    else if (!target) breaches.push(`${tool} is outside the fence`);
  }
  verdict("fence audit", [[breaches.length === 0, breaches.join("; ")]], lines.join("\n"));
}

const passed = results.filter((r) => r.pass).length;
console.log(`\n${passed}/${results.length} passed  model=${model.instanceId}/${model.model}  run=${runId}  seconds=${times.join(",")}  failed=${results.filter((r) => !r.pass).map((r) => r.name).join(",") || "none"}`);
// Also archive what T-3PO launched where a scenario did not expect it, such as on the ambiguous request.
for (const t of await tagged()) if (Date.parse(t.createdAt) >= t0 && !created.includes(t.threadId)) created.push(t.threadId);
console.log(`created: ${created.join(" ")}`);
if (!keep) for (const id of created) await client.dispatch({ type: "thread.archive", commandId: crypto.randomUUID(), threadId: id }).catch((e) => console.log(`archive ${id}: ${e}`));
client.close();
process.exit(passed === results.length ? 0 : 1);
