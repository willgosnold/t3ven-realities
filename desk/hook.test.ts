// The desk hook as Handy runs it: text on stdin, what to paste on stdout, the gateway called or not.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { join } from "node:path";

const HOOK = join(import.meta.dir, "t3po-hook");
let server: ReturnType<typeof Bun.serve>;
const heard: string[] = [];
let answer: (text: string) => Response;

beforeAll(() => {
  server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      if (req.method !== "POST" || !new URL(req.url).pathname.endsWith("/v1/say")) return new Response("no", { status: 404 });
      const text = await req.text();
      heard.push(text);
      return answer(text);
    },
  });
});
afterAll(() => server.stop(true));

const routing = (text: string) =>
  /^hey t-3po,/i.test(text) ? Response.json({ routed: "t3po", text: text.slice(10).trim(), sent: true }) : Response.json({ routed: "none", text, sent: false });

async function hook(stdin: string, opts: { args?: string[]; gateway?: string } = {}) {
  heard.length = 0;
  const p = Bun.spawn(["/bin/sh", HOOK, ...(opts.args ?? [])], {
    stdin: new TextEncoder().encode(stdin),
    env: { PATH: "/usr/bin:/bin", T3PO_GATEWAY: opts.gateway ?? `http://127.0.0.1:${server.port}/t3po` },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { out, err, code, heard: [...heard] };
}

test("an addressed sentence goes to the gateway and nothing is pasted", async () => {
  answer = routing;
  const r = await hook("Hey T-3PO, start a thread to fix the oauth redirect");
  expect(r).toMatchObject({ out: "", code: 0, heard: ["Hey T-3PO, start a thread to fix the oauth redirect"] });
  expect(r.err).toContain("Sent to T-3PO: start a thread to fix the oauth redirect");
});

test("every other sentence pastes exactly as it came", async () => {
  answer = routing;
  const text = `Dear Sam, it's "done" \\ and $HOME stays.`;
  expect(await hook(text)).toMatchObject({ out: text, code: 0, heard: [text] });
});

test("with the gateway down or refusing, the text pastes as it came, so nothing is lost", async () => {
  answer = () => Response.json({ error: "unauthorized" }, { status: 401 });
  expect(await hook("Hey T-3PO, go")).toMatchObject({ out: "Hey T-3PO, go", code: 0 });
  expect(await hook("Hey T-3PO, go", { gateway: "http://127.0.0.1:9/t3po" })).toMatchObject({ out: "Hey T-3PO, go", code: 0 });
});

test("as a command, the words are its arguments", async () => {
  answer = routing;
  expect(await hook("", { args: ["Hey", "T-3PO,", "what's", "running?"] })).toMatchObject({ out: "", heard: ["Hey T-3PO, what's running?"] });
});
