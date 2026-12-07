import type { ShellItem } from "./types.ts";

/**
 * Dev safety fence. With a prefix set, only threads whose title starts with it reach the HUD,
 * so simulated taps in a dev checkout cannot approve, answer or steer anyone's real threads.
 */
export function onlyTitled(items: ShellItem[], prefix: string): ShellItem[] {
  if (!prefix) return items;
  return items.flatMap((item): ShellItem[] => {
    if (item.kind === "snapshot") {
      return [{ ...item, threads: item.threads.filter((t) => t.title.startsWith(prefix)), archivedThreads: [] }];
    }
    if (item.kind === "thread.updated" && !item.thread.title.startsWith(prefix)) return [];
    return [item];
  });
}
