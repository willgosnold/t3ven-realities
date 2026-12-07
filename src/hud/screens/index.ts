// The screen registry. One line per screen, alphabetical. The type makes a missing entry a compile error.
import type { Screen, ScreenModule } from "../state.ts";
import { actions } from "./actions.ts";
import { approve } from "./approve.ts";
import { home } from "./home.ts";
import { pair } from "./pair.ts";
import { question } from "./question.ts";
import { quick } from "./quick.ts";
import { thread } from "./thread.ts";

export const screens: { [K in Screen["kind"]]: ScreenModule<Extract<Screen, { kind: K }>> } = {
  actions,
  approve,
  home,
  pair,
  question,
  quick,
  thread,
};
