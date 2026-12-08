// Facts: what T3 Code knows about a thread's work beyond the agent's own words, as the sidebar
// shows them. One line for a card or the thread screen, and the menu rows those facts call for.
import type { PullRequest, ThreadShell } from "../t3/types.ts";
import { textWidth } from "./text.ts";

const CHECKS: Record<NonNullable<PullRequest["checks"]>, string> = {
  passing: "checks pass",
  failing: "checks fail",
  pending: "checks running",
};

/** What a PR's state adds after its number. Checks stand for an open PR's state, since they say more. */
function status(pr: PullRequest): string | null {
  const checks = pr.checks ? CHECKS[pr.checks] : null;
  switch (pr.state) {
    case "open":
      return checks ?? "open";
    case "draft":
      return checks ? `draft  ${checks}` : "draft";
    case "merged":
    case "closed":
      return pr.state;
    case null:
      return null;
  }
}

function diffParts(diff: PullRequest["diff"]): string[] {
  if (!diff) return [];
  const lines = diff.additions || diff.deletions ? [`+${diff.additions} -${diff.deletions}`] : [];
  const files = diff.files ? [diff.files === 1 ? "1 file" : `${diff.files} files`] : [];
  return [...lines, ...files];
}

/**
 * `PR #12 checks pass  +120 -30  4 files`, cut from the end to fit `px`, or null when there is
 * nothing to say. Never a zero count.
 */
export function factsLine(t: ThreadShell, px: number): string | null {
  const pr = t.pullRequest;
  if (!pr) return null;
  const head = [`PR #${pr.number}`, status(pr)].filter(Boolean).join(" ");
  const parts = [head, ...diffParts(pr.diff)];
  while (parts.length > 1 && textWidth(parts.join("  ")) > px) parts.pop();
  return parts.join("  ");
}

/**
 * Words a card's menu offers to send because of the facts: `Merge it` when a finished thread's
 * PR is open with checks passing, `Fix the checks` when its checks fail. The agent does the work.
 */
export function factRows(t: ThreadShell): string[] {
  const pr = t.pullRequest;
  if (!pr || t.pendingRuntimeRequest) return [];
  if (pr.checks === "failing" && (pr.state === "open" || pr.state === "draft")) return ["Fix the checks"];
  const finished = t.status === "completed" || t.status === "idle";
  return finished && pr.state === "open" && pr.checks === "passing" ? ["Merge it"] : [];
}
