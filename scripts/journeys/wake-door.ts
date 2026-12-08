// The door: the gateway's POST /v1/say, reached through the desk hook as Handy runs it. Addressed
// words go to T-3PO and paste nothing; anything else pastes as it came and sends nothing. What
// T-3PO then started shows on the phone page as Sent to T-3PO, and its Undo is T-3PO's own.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Journey } from "../lib/journey.ts";
import { repoRoot } from "../lib/tag.ts";

async function hook(gateway: string, text: string): Promise<string> {
  const p = Bun.spawn(["/bin/sh", join(repoRoot, "desk/t3po-hook")], { stdin: new TextEncoder().encode(text), env: { PATH: "/usr/bin:/bin", T3PO_GATEWAY: gateway, T3PO_SECRET: "journey" }, stdout: "pipe", stderr: "pipe" });
  const out = await new Response(p.stdout).text();
  await p.exited;
  return out;
}

export const wakeDoor: Journey = {
  feature: "wake",
  scenario: "working",
  query: "rest=never",
  async run(j) {
    const port = String(20_000 + Math.floor(Math.random() * 20_000));
    mkdirSync(join(repoRoot, ".sim"), { recursive: true });
    rmSync(join(repoRoot, ".sim", "wake.json"), { force: true });
    // No tailnet here: the hook sends the secret, as off the tailnet.
    writeFileSync(join(repoRoot, ".sim", "no-tailnet.json"), JSON.stringify({ login: "" }));
    j.background("gateway", ["gateway/main.ts"], {
      VITE_T3_ORIGIN: j.fakeOrigin(),
      VITE_T3_TOKEN: "fake",
      GATEWAY_PORT: port,
      GATEWAY_SECRET: "journey",
      T3VEN_GATEWAY_ALL: "1",
      T3VEN_WAKE_FILE: join(repoRoot, ".sim", "wake.json"),
      T3VEN_TAILNET_FILE: join(repoRoot, ".sim", "no-tailnet.json"),
    });
    await j.logged("gateway", /gateway on http/);
    const gateway = `http://127.0.0.1:${port}/t3po`;
    await j.see(/1 agent working/);

    const plain = "Dear Sam, the staging certs are rotated.";
    const pasted = await hook(gateway, plain);
    j.note(`= hook, unaddressed: pasted ${JSON.stringify(pasted)}`);
    if (pasted !== plain) throw new Error(`the hook pasted ${JSON.stringify(pasted)}, not the words as they came`);
    await j.never(/message\.dispatch/, 2_000);

    const addressed = await hook(gateway, "Hey T-3PO, start a new thread to fix the oauth redirect");
    j.note(`= hook, addressed: pasted ${JSON.stringify(addressed)}`);
    if (addressed !== "") throw new Error(`the hook pasted ${JSON.stringify(addressed)} for words sent to T-3PO`);
    await j.server(/message\.dispatch on T-3PO: "start a new thread to fix the oauth redirect"/);
    await j.server(/launch fix the oauth redirect in proj-web by T-3PO/, 15_000);

    await j.revealPhone("Wake phrases");
    await j.seePhone(/Sent to T-3PO\s*Started: fix the oauth redirect/i, 20_000);
    await j.phoneShot("sent-to-t3po");
    await j.tapPhone("Undo");
    await j.server(/thread\.stop on fix the oauth redirect/);
    await j.server(/thread\.archive on fix the oauth redirect/);
    await j.saw(/Undone/, 10_000);
    await j.shot("undone-on-glasses");
  },
};
