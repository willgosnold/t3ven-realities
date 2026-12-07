// Launches demo threads for the notifier to report on: `finish` replies with a HUD block, `ask` asks a question.
import { connectT3 } from "../src/t3/client.ts";
import { demoTag } from "./lib/tag.ts";

const origin = process.env.VITE_T3_ORIGIN;
const token = process.env.VITE_T3_TOKEN;
const projectId = process.env.T3VEN_DEMO_PROJECT;
if (!origin || !token || !projectId) throw new Error("Missing VITE_T3_ORIGIN, VITE_T3_TOKEN or T3VEN_DEMO_PROJECT. Run scripts/dev-env.sh.");

const PROMPTS = {
  finish:
    "Do not use any tools. Reply with one sentence saying the notifier demo ran, then a blank line, then a block that starts with `HUD:` and has two short plain lines: 'Notifier demo done' and 'Nothing to review'.",
  ask: "Use your tool for asking the user a question to ask me whether the notifier demo should use green or amber, with those two options. Wait for my answer, then reply with one line.",
} as const;

const which = (process.argv[2] ?? "finish") as keyof typeof PROMPTS;
if (!(which in PROMPTS)) throw new Error(`Usage: bun scripts/notify-demo.ts [${Object.keys(PROMPTS).join("|")}]`);

const client = connectT3({ origin, token, onShellItems() {}, onStatus() {} });
for (let i = 0; ; i++) {
  try {
    const result = await client.launchThread({
      commandId: crypto.randomUUID(),
      projectId,
      title: `${demoTag()}: notify ${which}`,
      modelSelection: { instanceId: "claudeAgent", model: "claude-haiku-5-5" },
      runtimeMode: "full-access",
      interactionMode: "default",
      workspaceStrategy: { type: "root" },
      initialMessage: { text: PROMPTS[which], attachments: [] },
    });
    console.log((result as { threadId?: string }).threadId ?? result);
    break;
  } catch (e) {
    if (i >= 20) throw e;
    await new Promise((r) => setTimeout(r, 250));
  }
}
client.close();
process.exit(0);
