#!/usr/bin/env bun
// Builds the lexicon: the operator's own words, with how the recogniser mishears each. Reads,
// never writes, everything it mines: T3 with read requests only, git, gh, manifests, host and
// service names, and the ear's own corrections. Probes each new candidate with evidence with
// Piper voices and the recogniser, all on this machine, and writes <data>/lexicon.json for the
// ear, and <data>/lexicon-sentences.json, one sentence of the operator's own for each word they
// wrote, for the recorder's round (both mode 600). Prints counts only, never a word or a sentence.
// docs/EAR.md has the method and the numbers.
//
//   nice bun scripts/lexicon.ts [--data dir] [--budget 600] [--threads 2]
//   bun scripts/lexicon.ts --world names|heldout [--data dir]     a made-up world, for the benches
//   bun scripts/lexicon.ts --rule        how the candidate rule does on plain English and the held-out words
//   bun scripts/lexicon.ts --cost <lexicon.json>   what a take pays: the merge, and snapping with and without it
//
// <data> is EAR_DATA or ~/.local/share/t3ven-ear, beside the ear's other data; a made-up world
// defaults to /tmp/t3ven-lexicon-<world>. T3 is T3VEN_LEXICON_ORIGIN and T3VEN_LEXICON_TOKEN
// (a session paired with the orchestration:read scope), else VITE_T3_TOKEN with T3 found as
// tailnet/origin.ts says: the runtime file the timer names, or .env.local's VITE_T3_ORIGIN.
// --budget caps how many new words one build probes; answers are cached in
// <data>/lexicon-probes.json, so the next build goes on where this one stopped.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { parseArgs } from "node:util";
import { english } from "../ear/english.ts";
import { lexiconFiles, writePrivate } from "../ear/lexicon.ts";
import { build, candidates, evidence, heardRight, isCandidate, ownSentences, probeOrder, tokensOf, type Candidate, type Dated, type World } from "../ear/mine.ts";
import { dataDir } from "../ear/models.ts";
import { probe, probeCache, rawRecogniser } from "../ear/probe.ts";
import { HELD_OUT } from "../src/labs/ear/heldout.ts";
import { SESSION } from "../src/labs/ear/sentences.ts";
import { evidenceOf, keyOf, SOURCES, type Word } from "../src/voice/lexicon.ts";
import { vocabulary } from "../src/voice/vocabulary.ts";
import { withoutHudSuffix } from "../src/t3/old-hud.ts";
import { t3Origin } from "../tailnet/origin.ts";

const { values } = parseArgs({
  options: {
    world: { type: "string", default: "live" },
    data: { type: "string" },
    budget: { type: "string", default: "600" },
    threads: { type: "string", default: "2" },
    rule: { type: "boolean", default: false },
    cost: { type: "string" },
  },
  allowPositionals: true,
});

if (values.cost) {
  // A 25-word final, the names corpus's 102 session hints, and the lexicon's first 100 entries.
  const { asWords, correctWithHints } = await import("../ear/hints.ts");
  const { decodeLexicon, EAR_LIMITS, forTake } = await import("../src/voice/lexicon.ts");
  const session = vocabulary(SESSION);
  const entries = decodeLexicon(JSON.parse(readFileSync(values.cost, "utf8"))).entries.slice(0, 100);
  const final = "so I think we should open the ear client and check how it reconnects then tell the parakeet thread to drop the whisper fallback before lunch";
  const time = (f: () => unknown, n = 300) => {
    for (let i = 0; i < 20; i++) f();
    const t0 = performance.now();
    for (let i = 0; i < n; i++) f();
    return +((performance.now() - t0) / n).toFixed(3);
  };
  const merged = forTake(session, entries, EAR_LIMITS);
  console.log(JSON.stringify({
    finalWords: final.split(" ").length, sessionHints: session.length, lexiconEntries: entries.length, mergedWords: merged.length,
    aliases: merged.reduce((a, w) => a + w.aliases.length, 0),
    mergeMs: time(() => forTake(session, entries, EAR_LIMITS)),
    snapSessionMs: time(() => correctWithHints(final, asWords(session))),
    snapMergedMs: time(() => correctWithHints(final, merged)),
  }, null, 1));
  process.exit(0);
}

if (values.rule) {
  // Plain English: the references of the real-speech stand-in (scripts/ear-public.py).
  const eng = await english();
  const pub = join(dataDir(), "public");
  const refs = [...new Set((JSON.parse(readFileSync(join(pub, "index.json"), "utf8")) as { text: string }[]).map((c) => c.text))];
  const toks = refs.flatMap(tokensOf).filter((t) => /[a-z]/i.test(t));
  const common = Number(process.env.COMMON ?? 10_000);
  const flagged = toks.filter((t) => isCandidate(t, eng, common));
  const held = HELD_OUT.filter((h) => h.kind === "person" || isCandidate(h.term, eng, common));
  console.log(JSON.stringify({
    common,
    plainEnglish: { sentences: refs.length, tokens: toks.length, flagged: flagged.length, percent: +((100 * flagged.length) / toks.length).toFixed(1), flaggedWords: [...new Set(flagged.map((t) => t.toLowerCase()))].sort() },
    heldOut: { words: HELD_OUT.length, candidates: held.length, missed: HELD_OUT.filter((h) => !held.includes(h)).map((h) => h.term) },
  }, null, 1));
  process.exit(0);
}

/** Facts about the sources, as counts. */
const facts: Record<string, number | string> = {};
const count = (key: string, n = 1) => void (facts[key] = Number(facts[key] ?? 0) + n);

function run(cmd: string[], cwd?: string): string {
  const r = spawnSync(cmd[0]!, cmd.slice(1), { cwd, encoding: "utf8", timeout: 60_000, maxBuffer: 64 << 20 });
  return r.status === 0 ? r.stdout : "";
}

const read = (file: string) => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
};

/** Dependency names a manifest declares: package.json, Cargo.toml, pyproject.toml, go.mod. */
function manifestDependencies(root: string): string[] {
  const out: string[] = [];
  try {
    const pkg = JSON.parse(read(join(root, "package.json")) || "{}") as Record<string, Record<string, string> | undefined>;
    for (const k of ["dependencies", "devDependencies", "peerDependencies"]) out.push(...Object.keys(pkg[k] ?? {}).map((d) => d.replace(/^@[^/]+\//, "")));
  } catch {}
  for (const section of read(join(root, "Cargo.toml")).split(/^\[/m).filter((s) => /^[\w.-]*dependencies\]/.test(s)))
    for (const m of section.matchAll(/^([A-Za-z0-9_-]+)\s*=/gm)) out.push(m[1]!);
  const py = read(join(root, "pyproject.toml"));
  for (const m of py.matchAll(/^\s*"([A-Za-z0-9_.-]+)[^"]*",?$/gm)) out.push(m[1]!);
  for (const m of read(join(root, "go.mod")).matchAll(/^\s*(?:require\s+)?([\w.-]+\/[\w./-]+)\s+v/gm)) out.push(m[1]!.split("/").at(-1)!);
  return out;
}

/** The operator's world on this machine, read-only. */
async function liveWorld(dir: string): Promise<World> {
  const { connectLive } = await import("./lib/live.ts");
  const live = await connectLive(process.env.T3VEN_LEXICON_ORIGIN ?? t3Origin().origin(), process.env.T3VEN_LEXICON_TOKEN ?? process.env.VITE_T3_TOKEN);
  const headers = { "x-t3-orchestration-protocol": "2" };
  type Row = { id: string; title: string; updatedAt?: string; settledAt?: string };
  type Project = { id: string; title: string; workspaceRoot?: string; updatedAt?: string };

  const threads = new Map<string, Row>();
  for (const t of live.shell.values() as Iterable<Row>) threads.set(t.id, t);
  const archived = (await live.client.request("orchestration.getArchivedShellSnapshot", {})) as { threads?: Row[]; projects?: Project[] };
  for (const t of archived.threads ?? []) threads.set(t.id, t);
  for (let before: { settledAt: string; threadId?: string } = { settledAt: new Date().toISOString() }; ; ) {
    const page = (await live.client.request("orchestration.getOlderSettledThreads", { before, limit: 50 })) as { threads?: Row[] };
    const rows = page.threads ?? [];
    for (const t of rows) threads.set(t.id, t);
    const last = rows.at(-1);
    if (rows.length < 50 || !last?.settledAt) break;
    before = { settledAt: last.settledAt, threadId: last.id };
  }

  const messages: Dated[] = [];
  for (const t of threads.values()) {
    if (t.title.startsWith("t3ven demo")) continue;
    count("threads");
    const body = (await live.client.get(`/api/orchestration/threads/${encodeURIComponent(t.id)}/transcript`, headers).catch(() => null)) as { items?: { item?: { type?: string; createdBy?: string; text?: string; startedAt?: string; createdAt?: string; scheduledTaskId?: string; idleCompaction?: string; context?: { guest?: unknown } } }[] } | null;
    for (const { item } of body?.items ?? []) {
      if (item?.type !== "user_message" || item.createdBy !== "user" || !item.text) continue;
      // T3's own marks of a message no person typed here: a schedule, a guest, its idle compaction.
      if (item.scheduledTaskId || item.context?.guest || item.idleCompaction || /^\[Triggered by schedule task: /.test(item.text)) {
        count("machineMessages");
        continue;
      }
      // Long messages are pasted logs and files, not words the operator says.
      if (item.text.length > 4000) continue;
      messages.push({ text: withoutHudSuffix(item.text), at: item.startedAt ?? item.createdAt ?? null });
    }
  }
  count("messages", messages.length);

  const t3: Word[] = [];
  const settings = (await live.client.request("server.getSettings", {}).catch(() => null)) as { speechProjectCustomWords?: Word[]; projectSettingsOverrides?: Record<string, { speechProjectCustomWords?: Word[] }> } | null;
  for (const w of [...(settings?.speechProjectCustomWords ?? []), ...Object.values(settings?.projectSettingsOverrides ?? {}).flatMap((o) => o.speechProjectCustomWords ?? [])]) t3.push(w);
  facts.t3ProjectWords = settings ? t3.length : "unreadable";
  facts.t3PersonalWords = "device-local in T3's client settings; no server read reaches them";
  live.close();

  const projects: Dated[] = [];
  const branches: Dated[] = [];
  const dependencies: Dated[] = [];
  const machines: Dated[] = [];
  const people: Dated[] = [];
  const repos = new Set<string>();
  // The operator's commit identities: a repository none of them committed to is one they only cloned.
  const gh = JSON.parse(run(["gh", "api", "user"]) || "{}") as { id?: number; login?: string };
  const me = new Set([run(["git", "config", "--global", "user.email"]).trim(), ...(gh.id ? [`${gh.id}+${gh.login}@users.noreply.github.com`, `${gh.login}@users.noreply.github.com`] : [])].filter(Boolean).map((e) => e.toLowerCase()));
  for (const p of archived.projects ?? []) {
    count("projects");
    projects.push({ text: p.title, at: p.updatedAt ?? null });
    const root = p.workspaceRoot;
    if (!root || !existsSync(root)) continue;
    const top = run(["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], root).trim();
    if (!top || repos.has(top)) continue;
    repos.add(top);
    count("repositories");
    projects.push({ text: basename(root), at: p.updatedAt ?? null });
    const log = run(["git", "log", "--all", "--no-merges", "-n", "20000", "--format=%aN%x09%aI%x09%cN%x09%cI%x09%aE%x09%cE"], root).split("\n").map((l) => l.split("\t"));
    const mine = [...me, run(["git", "config", "user.email"], root).trim().toLowerCase()].filter(Boolean);
    const committed = log.some(([, , , , aE, cE]) => mine.includes((aE ?? "").toLowerCase()) || mine.includes((cE ?? "").toLowerCase()));
    count(committed ? "repositoriesCommittedTo" : "repositoriesOnlyCloned");
    for (const [a, aAt, c, cAt] of log) {
      if (!committed) {
        if (a) count("peopleInClonedRepositories");
        continue;
      }
      if (a) people.push({ text: a, at: aAt ?? null });
      if (c && c !== a) people.push({ text: c, at: cAt ?? null });
    }
    for (const line of run(["git", "for-each-ref", "--format=%(refname:lstrip=-1)%09%(committerdate:iso-strict)", "refs/heads"], root).split("\n")) {
      const [ref, at] = line.split("\t");
      for (const w of (ref ?? "").split(/[/_.-]+/)) if (w) branches.push({ text: w, at: at ?? null });
    }
    for (const d of manifestDependencies(root)) dependencies.push({ text: d, at: null });
    const nwo = /github\.com[:/]([^/\s]+\/[^/\s]+?)(?:\.git)?$/.exec(run(["git", "remote", "get-url", "origin"], root).trim())?.[1];
    if (nwo && committed) {
      const prs = JSON.parse(run(["gh", "pr", "list", "-R", nwo, "--state", "all", "--limit", "300", "--json", "author,createdAt"]) || "[]") as { author?: { name?: string; is_bot?: boolean }; createdAt?: string }[];
      count("pullRequests", prs.length);
      for (const pr of prs) if (pr.author?.name && !pr.author.is_bot) people.push({ text: pr.author.name, at: pr.createdAt ?? null });
    }
  }
  for (const m of read(join(homedir(), ".ssh", "config")).matchAll(/^\s*Host\s+(.+)$/gim)) for (const h of m[1]!.split(/\s+/)) if (!/[*?]/.test(h)) machines.push({ text: h, at: null });
  try {
    const ts = JSON.parse(run(["tailscale", "status", "--json"]) || "{}") as { Self?: { HostName?: string }; Peer?: Record<string, { HostName?: string }> };
    for (const p of [ts.Self, ...Object.values(ts.Peer ?? {})]) if (p?.HostName) machines.push({ text: p.HostName, at: null });
  } catch {}
  for (const line of run(["systemctl", "--user", "list-unit-files", "--no-legend", "--type=service,timer"]).split("\n")) {
    const unit = line.split(/\s+/)[0]?.replace(/\.(service|timer)$/, "").replace(/@$/, "");
    if (unit) machines.push({ text: unit, at: null });
  }
  count("people", people.length);

  const corrections = read(lexiconFiles(dir).corrections)
    .split("\n")
    .flatMap((l) => {
      try {
        const c = JSON.parse(l) as { heard?: string; wrote?: string; at?: string };
        return c.heard && c.wrote ? [{ heard: c.heard, wrote: c.wrote, at: c.at ?? null }] : [];
      } catch {
        return [];
      }
    });
  count("corrections", corrections.length);
  return { messages, people, projects, branches, dependencies, machines, t3, corrections };
}

/** The names corpus's own world: the session in src/labs/ear/sentences.ts. */
const namesWorld = (): World => ({
  messages: SESSION.activity.map((text) => ({ text, at: null })),
  people: [],
  projects: [...SESSION.names, ...vocabulary(SESSION)].map((text) => ({ text, at: null })),
  branches: SESSION.branches.map((text) => ({ text, at: null })),
  dependencies: [],
  machines: [],
  t3: [],
  corrections: [],
});

/** The held-out terms: words no session holds. */
const heldOutWorld = (): World => ({
  messages: [],
  people: HELD_OUT.filter((h) => h.kind === "person").map((h) => ({ text: h.term, at: null })),
  projects: HELD_OUT.filter((h) => h.kind !== "person").map((h) => ({ text: h.term, at: null })),
  branches: [],
  dependencies: [],
  machines: [],
  t3: [],
  corrections: [],
});

const worlds: Record<string, (dir: string) => World | Promise<World>> = { live: liveWorld, names: namesWorld, heldout: heldOutWorld };
const make = worlds[values.world!];
if (!make) throw new Error(`--world is one of ${Object.keys(worlds).join(", ")}`);
const dir = values.data ?? (values.world === "live" ? dataDir() : `/tmp/t3ven-lexicon-${values.world}`);
mkdirSync(dir, { recursive: true, mode: 0o700 });

const t0 = performance.now();
const world = await make(dir);
const gathered = performance.now();
const eng = await english();
// A person says a held-out name the way it is meant; tell the voices so.
const says = new Map(HELD_OUT.map((h) => [h.term.toLowerCase(), h.say ?? h.term]));
const cs: Candidate[] = candidates(world, eng).map((c) => (values.world === "heldout" ? { ...c, say: says.get(c.term.toLowerCase()) ?? c.say } : c));
const cache = probeCache(join(dir, "lexicon-probes.json"));
const fresh = probeOrder(cs).filter((c) => !cache.get(c.say)).slice(0, Number(values.budget));
const spent = fresh.length ? await probe(fresh.map((c) => c.say), cache, await rawRecogniser(Number(values.threads))) : { synthMs: 0, decodeMs: 0 };
const heard = new Map(cs.flatMap((c) => (cache.get(c.say) ? [[c.say, cache.get(c.say)!] as const] : [])));
const lexicon = build(cs, heard, eng, new Date());
writePrivate(lexiconFiles(dir).lexicon, JSON.stringify(lexicon, null, 1) + "\n");
const wrote = [...lexicon.entries, ...lexicon.fine].filter((e) => e.said > 0).map((e) => e.term);
const sentences = ownSentences(world.messages, wrote);
writePrivate(lexiconFiles(dir).sentences, JSON.stringify({ sentences: Object.fromEntries(sentences) }, null, 1) + "\n");

const bySource = Object.fromEntries(
  SOURCES.map((s) => {
    const mine = cs.filter((c) => c.sources.includes(s));
    const probed = mine.filter((c) => heard.has(c.say));
    const entries = lexicon.entries.filter((e) => e.sources.includes(s));
    return [s, {
      candidates: mine.length,
      probed: probed.length,
      heardRightEveryTime: probed.filter((c) => heard.get(c.say)!.every((h) => h !== null && heardRight(h, c.term))).length,
      noEvidence: mine.filter((c) => evidence(c) === "none").length,
      earnedSlot: entries.length,
      withAliases: entries.filter((e) => e.aliases.length).length,
    }];
  }).filter(([, v]) => (v as { candidates: number }).candidates > 0),
);
console.log(JSON.stringify({
  world: values.world,
  sources: facts,
  candidates: cs.length,
  probedThisBuild: fresh.length,
  notYetProbed: probeOrder(cs).filter((c) => !cache.get(c.say)).length,
  bySource,
  entries: lexicon.entries.length,
  byEvidence: Object.fromEntries((["uses", "name", "none"] as const).map((k) => [k, { candidates: cs.filter((c) => evidence(c) === k).length, entries: lexicon.entries.filter((e) => evidenceOf(e) === k).length }])),
  ownSentences: { wordsWritten: wrote.length, withSentence: wrote.filter((t) => sentences.has(keyOf(t))).length },
  withAliases: lexicon.entries.filter((e) => e.aliases.length).length,
  seconds: { gather: +((gathered - t0) / 1000).toFixed(1), synth: +(spent.synthMs / 1000).toFixed(1), decode: +(spent.decodeMs / 1000).toFixed(1), all: +((performance.now() - t0) / 1000).toFixed(1) },
}, null, 1));
process.exit(0);
