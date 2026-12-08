// Shared plumbing for the t3po-* scripts: the current `t3` binary, the demo fence and HTTP reads.
import { readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { demoTag } from "./lib/tag.ts";

export const env = (() => {
  const origin = process.env.VITE_T3_ORIGIN;
  const token = process.env.VITE_T3_TOKEN;
  const demoProject = process.env.T3VEN_DEMO_PROJECT;
  if (!origin || !token || !demoProject) throw new Error("Missing VITE_T3_ORIGIN, VITE_T3_TOKEN or T3VEN_DEMO_PROJECT. Run scripts/dev-env.sh.");
  return { origin: origin.replace(/\/+$/, ""), token, demoProject, tag: demoTag() };
})();

/** The newest 0.1.15 runtime; the `t3` on PATH is an older shim without `thread`. */
export const t3Bin = (() => {
  const dir = join(homedir(), ".t3/runtime/versions");
  const v = readdirSync(dir).filter((d) => d.startsWith("0.1.15")).sort().at(-1);
  if (!v) throw new Error(`no 0.1.15 runtime under ${dir}`);
  return join(dir, v, "t3");
})();

export interface RunResult {
  threadId: string;
  status: string;
  reply: string;
  error: string | null;
  ms: number;
}

export interface Model {
  provider: string;
  model: string;
  options: string[];
}

/** `claudeAgent/claude-haiku-5-5` or `codex/gpt-6.1-terra:reasoningEffort=low`. */
export function parseModel(spec: string): Model {
  const [id, ...opts] = spec.split(":");
  const [provider, model] = id!.split("/");
  if (!provider || !model) throw new Error(`bad model ${spec}`);
  return { provider, model, options: opts };
}

async function t3(args: string[], stdin: string): Promise<RunResult> {
  const t0 = performance.now();
  const p = Bun.spawn([t3Bin, ...args], { stdin: new Blob([stdin]), stdout: "pipe", stderr: "pipe" });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  await p.exited;
  const ms = Math.round(performance.now() - t0);
  try {
    const j = JSON.parse(out) as Partial<RunResult>;
    return { threadId: j.threadId ?? "", status: j.status ?? "unknown", reply: j.reply ?? "", error: j.error ?? null, ms };
  } catch {
    throw new Error(`t3 ${args.slice(0, 2).join(" ")} failed: ${(out + err).slice(0, 500)}`);
  }
}

/** Starts a thread whose title carries this checkout's demo tag. `wait` blocks until the run ends. */
export function startThread(project: string, title: string, message: string, model: Model, wait = true): Promise<RunResult> {
  if (!title.startsWith(env.tag)) throw new Error(`fence: title must start with "${env.tag}"`);
  const args = ["thread", "start", project, "-", "--title", title, "--provider", model.provider, "--model", model.model, "--json"];
  for (const o of model.options) args.push("--option", o);
  if (wait) args.push("--wait");
  return t3(args, message);
}

export function sendThread(threadId: string, message: string, wait = true): Promise<RunResult> {
  return t3(["thread", "send", threadId, "-", "--json", ...(wait ? ["--wait"] : [])], message);
}

const headers = () => ({ authorization: `Bearer ${env.token}`, "x-t3-orchestration-protocol": "2" });

export async function getJson(path: string): Promise<unknown> {
  const res = await fetch(`${env.origin}${path}`, { headers: headers() });
  if (!res.ok) throw new Error(`GET ${path}: ${res.status}`);
  return res.json();
}

export interface Project {
  id: string;
  title: string;
  workspaceRoot: string;
}

export async function projects(): Promise<Project[]> {
  const { projects } = (await getJson("/api/projects")) as { projects: Project[] };
  return projects;
}

export interface TranscriptItem {
  type: string;
  text?: string;
  [k: string]: unknown;
}

/** Every item of a thread's transcript, oldest first. */
export async function transcript(threadId: string): Promise<TranscriptItem[]> {
  const body = (await getJson(`/api/orchestration/threads/${encodeURIComponent(threadId)}/transcript`)) as {
    items?: { item?: TranscriptItem }[];
  };
  return (body.items ?? []).flatMap((e) => (e.item ? [e.item] : []));
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface ThreadInfo {
  threadId: string;
  projectId: string;
  title: string;
  status: string;
  branch: string | null;
  worktreePath: string | null;
  archived: boolean;
  createdAt: string;
}

async function t3json(args: string[]): Promise<unknown> {
  const p = Bun.spawn([t3Bin, ...args, "--json"], { stdout: "pipe", stderr: "pipe" });
  const out = await new Response(p.stdout).text();
  if ((await p.exited) !== 0) throw new Error(`t3 ${args.join(" ")}: ${out.slice(0, 300)}${await new Response(p.stderr).text()}`);
  return JSON.parse(out);
}

export const show = async (threadId: string): Promise<ThreadInfo> =>
  ((await t3json(["thread", "show", threadId, "--messages", "0"])) as { thread: ThreadInfo }).thread;

export const listThreads = async (projectId: string): Promise<ThreadInfo[]> =>
  (await t3json(["thread", "list", "--project", projectId])) as ThreadInfo[];

const BUSY = new Set(["preparing", "queued", "starting", "running"]);

/** Polls until the thread's run ends. */
export async function settle(threadId: string, timeoutMs = 600_000): Promise<ThreadInfo> {
  for (const end = Date.now() + timeoutMs; ; await sleep(2000)) {
    const t = await show(threadId);
    if (!BUSY.has(t.status) || Date.now() > end) return t;
  }
}

export interface TurnUsage {
  /** The model the provider reported running the turn, which can differ from the one asked for. */
  model: string | null;
  /** Every input token, cached ones included. */
  input: number | null;
  cached: number | null;
  output: number | null;
  seconds: number | null;
}

/** Each provider turn of a thread, oldest first, with the token use T3 recorded for it. */
export async function turnUsage(threadId: string): Promise<TurnUsage[]> {
  type Usage = { inputTokens?: number; cachedInputTokens?: number; outputTokens?: number };
  type Turn = { startedAt: string | null; completedAt: string | null; model?: string; turnTokenUsage?: Usage };
  const body = (await getJson(`/api/orchestration/threads/${encodeURIComponent(threadId)}/bounded`)) as { projection?: { providerTurns?: Turn[] } };
  const secs = (t: Turn) => (t.startedAt && t.completedAt ? (Date.parse(t.completedAt) - Date.parse(t.startedAt)) / 1000 : null);
  return [...(body.projection?.providerTurns ?? [])]
    .sort((a, b) => (a.startedAt ?? "").localeCompare(b.startedAt ?? ""))
    .map((t) => ({
      model: t.model ?? null,
      input: t.turnTokenUsage?.inputTokens ?? null,
      cached: t.turnTokenUsage?.cachedInputTokens ?? null,
      output: t.turnTokenUsage?.outputTokens ?? null,
      seconds: secs(t),
    }));
}
