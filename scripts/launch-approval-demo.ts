// Launches a thread that will block on a tool approval, so the HUD has something to approve.
import { connectT3 } from "../src/t3/client.ts";
import { demoTag } from "./lib/tag.ts";

const PROJECT_ID = "bce89d5a-cf0c-4a35-ba82-6539474e32fe";
const origin = process.env.VITE_T3_ORIGIN;
const token = process.env.VITE_T3_TOKEN;
if (!origin || !token) throw new Error("Missing VITE_T3_ORIGIN / VITE_T3_TOKEN. Run scripts/dev-env.sh.");

const client = connectT3({ origin, token, onShellItems() {}, onStatus() {} });
// Wait for the socket; request() rejects while offline.
let result: unknown;
for (let i = 0; ; i++) {
  try {
    result = await client.launchThread({
      commandId: crypto.randomUUID(),
      projectId: PROJECT_ID,
      title: `${demoTag()}: approval`,
      modelSelection: { instanceId: "claudeAgent", model: "claude-haiku-5-5" },
      runtimeMode: "approval-required",
      interactionMode: "default",
      workspaceStrategy: { type: "root" },
      initialMessage: { text: "Create a file named g2-demo.txt containing the word hello, using your file write tool. Then say done.", attachments: [] },
    });
    break;
  } catch (e) {
    if (i >= 20) throw e;
    await new Promise((r) => setTimeout(r, 250));
  }
}
console.log((result as { threadId?: string }).threadId ?? result);
client.close();
process.exit(0);
