// The held-out set: words a lexicon is for and a session never holds. People's first names,
// lowercase jargon, tools and acronyms, each in a sentence of its own. None is in the names
// corpus's session (src/labs/ear/sentences.ts), so the session's vocabulary cannot help by
// construction. The names are invented for this set, not anyone the operator knows.
// `bun scripts/ear-corpus.ts --heldout` speaks the sentences; docs/EAR.md has the numbers.
import type { Sentence } from "./sentences.ts";

export interface HeldOut {
  term: string;
  kind: "person" | "jargon" | "tool" | "acronym";
  /** How a person says it, where a voice would read the spelling wrong. */
  say?: string;
  /** A sentence that uses it. */
  text: string;
}

export const HELD_OUT: readonly HeldOut[] = [
  { term: "Siobhan", kind: "person", say: "shiv awn", text: "Ask Siobhan to review the migration before lunch." },
  { term: "Aoife", kind: "person", say: "ee fa", text: "Aoife said the staging deploy is blocked." },
  { term: "Niamh", kind: "person", say: "neeve", text: "Send the test plan to Niamh when it is done." },
  { term: "Saoirse", kind: "person", say: "seer sha", text: "Saoirse owns the billing service now." },
  { term: "Tadhg", kind: "person", say: "tige", text: "Pair with Tadhg on the flaky login test." },
  { term: "Caoimhe", kind: "person", say: "kee va", text: "Caoimhe wants the dashboard by Thursday." },
  { term: "Oisin", kind: "person", say: "uh sheen", text: "Tell Oisin the build is green again." },
  { term: "Ngozi", kind: "person", say: "en go zee", text: "Ngozi found the memory leak in the worker." },
  { term: "Chidi", kind: "person", say: "chee dee", text: "Loop in Chidi on the payments rewrite." },
  { term: "Oluwaseun", kind: "person", say: "oh loo wah sheh oon", text: "Oluwaseun approved the schema change." },
  { term: "Thandiwe", kind: "person", say: "tan dee way", text: "Thandiwe is on call this weekend." },
  { term: "Xiomara", kind: "person", say: "see oh mara", text: "Xiomara asked for a smaller pull request." },
  { term: "Anouk", kind: "person", say: "ah nook", text: "Anouk will merge it after the release." },
  { term: "Joost", kind: "person", say: "yoast", text: "Check with Joost before you touch the cache." },
  { term: "Wojciech", kind: "person", say: "voy chek", text: "Wojciech wrote the original parser." },
  { term: "Grzegorz", kind: "person", say: "gzheh gosh", text: "Grzegorz has the credentials for the bucket." },
  { term: "Mihai", kind: "person", say: "mee high", text: "Mihai is fixing the retry logic today." },
  { term: "Ravindra", kind: "person", say: "ra vin dra", text: "Ravindra wants the logs from last night." },
  { term: "Yevgenia", kind: "person", say: "yev gen ya", text: "Yevgenia will demo the new onboarding flow." },
  { term: "Kwabena", kind: "person", say: "kwa beh na", text: "Kwabena set up the preview environments." },
  { term: "tailnet", kind: "jargon", text: "Put the ear on the tailnet and test it from the phone." },
  { term: "kubelet", kind: "jargon", text: "The kubelet keeps restarting the pod." },
  { term: "monorepo", kind: "jargon", text: "Move the shared types into the monorepo." },
  { term: "codemod", kind: "jargon", text: "Write a codemod for the import rename." },
  { term: "upsert", kind: "jargon", text: "Use an upsert so the job can run twice." },
  { term: "memoize", kind: "jargon", text: "Memoize the expensive selector in the sidebar." },
  { term: "debounce", kind: "jargon", text: "Debounce the search box by two hundred milliseconds." },
  { term: "refetch", kind: "jargon", text: "Refetch the threads when the socket reconnects." },
  { term: "nullish", kind: "jargon", text: "Use nullish coalescing instead of the or." },
  { term: "tokenizer", kind: "jargon", text: "The tokenizer splits the identifier wrong." },
  { term: "quantize", kind: "jargon", text: "Quantize the model to eight bits and measure again." },
  { term: "dedupe", kind: "jargon", text: "Dedupe the events before they reach the store." },
  { term: "kubectl", kind: "jargon", say: "cube control", text: "Run kubectl get pods in the staging namespace." },
  { term: "nginx", kind: "jargon", say: "engine x", text: "Restart nginx after the certificate renews." },
  { term: "systemd", kind: "jargon", say: "system d", text: "Make it a systemd user unit with a timer." },
  { term: "linter", kind: "jargon", text: "The linter fails on the generated files." },
  { term: "Grafana", kind: "tool", text: "Add a Grafana panel for the queue depth." },
  { term: "Terraform", kind: "tool", text: "The Terraform plan wants to replace the database." },
  { term: "pnpm", kind: "tool", say: "p n p m", text: "Switch the workspace to pnpm and lock the versions." },
  { term: "Vercel", kind: "tool", text: "The Vercel preview is still building." },
  { term: "Supabase", kind: "tool", text: "Move the auth tables to Supabase." },
  { term: "Tauri", kind: "tool", say: "tow ree", text: "Wrap the web app in Tauri for the desktop build." },
  { term: "Zod", kind: "tool", text: "Validate the payload with Zod at the boundary." },
  { term: "Hono", kind: "tool", say: "hoe no", text: "Rewrite the server routes with Hono." },
  { term: "Ollama", kind: "tool", say: "oh lama", text: "Run the small model locally with Ollama." },
  { term: "esbuild", kind: "tool", say: "e s build", text: "Bundle the worker with esbuild instead." },
  { term: "Turborepo", kind: "tool", say: "turbo repo", text: "Turborepo caches the test task now." },
  { term: "Playwright", kind: "tool", text: "The Playwright test times out on the login page." },
  { term: "Svelte", kind: "tool", say: "svelt", text: "Port the settings page to Svelte." },
  { term: "Deno", kind: "tool", say: "dee no", text: "Try the script under Deno to compare." },
  { term: "Kysely", kind: "tool", say: "key seh lee", text: "Build the query with Kysely, not raw strings." },
  { term: "Valibot", kind: "tool", say: "vally bot", text: "Valibot gives a smaller bundle than the other one." },
  { term: "Caddy", kind: "tool", text: "Put Caddy in front of the API for the certificates." },
  { term: "Drizzle", kind: "tool", text: "Generate the migration with Drizzle." },
  { term: "Biome", kind: "tool", say: "bye ome", text: "Format the repo with Biome before you commit." },
  { term: "Sentry", kind: "tool", text: "Sentry shows the crash on Android only." },
  { term: "Postgres", kind: "tool", say: "post gres", text: "Point the tests at a local Postgres." },
  { term: "Redis", kind: "tool", say: "red iss", text: "Keep the sessions in Redis for now." },
  { term: "SQLite", kind: "acronym", say: "sequel light", text: "Keep the cache in SQLite on the device." },
  { term: "gRPC", kind: "acronym", say: "g r p c", text: "The gRPC call fails behind the proxy." },
  { term: "tRPC", kind: "acronym", say: "t r p c", text: "Replace the REST client with tRPC." },
  { term: "OIDC", kind: "acronym", say: "o i d c", text: "Log in with OIDC instead of the API key." },
  { term: "WASM", kind: "acronym", say: "wazzum", text: "Compile the parser to WASM for the browser." },
  { term: "mTLS", kind: "acronym", say: "m t l s", text: "Turn on mTLS between the services." },
  { term: "CRDT", kind: "acronym", say: "c r d t", text: "Use a CRDT so the edits merge offline." },
  { term: "JWT", kind: "acronym", say: "j w t", text: "The JWT expires after an hour." },
];

/** Each held-out sentence, said the way a person says its word. */
export const HELD_OUT_SENTENCES: readonly Sentence[] = HELD_OUT.map((h, i) => ({
  id: `heldout-${i}`,
  text: h.text,
  say: h.say ? h.text.replace(h.term, h.say) : h.text,
}));
