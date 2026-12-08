// Snooze: how long a card stays out of the deck. T3 Code's own snooze, so its sidebar agrees.
import { putAway } from "../open.ts";
import { onDeck } from "./card.ts";
import { threadName } from "../shell.ts";
import type { Screen, ScreenModule, SnoozeFor } from "../state.ts";

type Snooze = Extract<Screen, { kind: "snooze" }>;

const HOUR = 3_600_000;

/** When each choice wakes the thread, from `now`. Tomorrow is 9:00 local, as T3 Code's preset. */
const CHOICES: { until: SnoozeFor; label: string; from(now: number): Date }[] = [
  { until: "1h", label: "1 hour", from: (now) => new Date(now + HOUR) },
  { until: "3h", label: "3 hours", from: (now) => new Date(now + 3 * HOUR) },
  {
    until: "tomorrow",
    label: "Tomorrow",
    from(now) {
      const d = new Date(now);
      d.setDate(d.getDate() + 1);
      d.setHours(9, 0, 0, 0);
      return d;
    },
  },
];

export const snooze: ScreenModule<Snooze> = {
  view(state, s) {
    const t = state.shell.threads.get(s.threadId)!;
    return {
      strip: { text: threadName(state.shell, t), aside: "snooze" },
      body: { kind: "list", items: CHOICES.map((c) => ({ label: c.label, target: { kind: "snooze", threadId: s.threadId, until: c.until } })) },
    };
  },

  update(state, s, msg) {
    const target = msg.type === "tap" ? msg.target : null;
    if (target?.kind !== "snooze" || target.threadId !== s.threadId) return;
    const until = CHOICES.find((c) => c.until === target.until)!.from(state.now).toISOString();
    return putAway(state, s.threadId, { type: "t3.snooze", threadId: s.threadId, until }, "Snoozed");
  },

  alive: (state, s) => onDeck(state, s.threadId),

  talksTo: (_state, s) => ({ kind: "thread", threadId: s.threadId }),
};
