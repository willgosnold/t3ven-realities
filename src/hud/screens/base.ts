// The base card's menu on Now: talk to T-3PO, or see which agents are working.
import { talk } from "../open.ts";
import { push, type Screen, type ScreenModule } from "../state.ts";

type Base = Extract<Screen, { kind: "base" }>;

export const base: ScreenModule<Base> = {
  view: () => ({
    strip: { text: "Now" },
    body: {
      kind: "list",
      items: [
        { label: "Talk to T-3PO", target: { kind: "talk", to: { kind: "concierge" } } },
        { label: "Working", target: { kind: "working" } },
      ],
    },
  }),

  update(state, _s, msg) {
    if (msg.type !== "tap") return;
    if (msg.target?.kind === "talk") return talk(state, msg.target.to);
    if (msg.target?.kind === "working") return { state: push(state, { kind: "working" }), effects: [] };
  },
};
