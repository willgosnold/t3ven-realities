// The screen registry. One line per screen, alphabetical. The type makes a missing entry a compile error.
import type { Screen, ScreenModule } from "../state.ts";
import { approve } from "./approve.ts";
import { home } from "./home.ts";
import { thread } from "./thread.ts";

export const screens: { [K in Screen["kind"]]: ScreenModule<Extract<Screen, { kind: K }>> } = {
  approve,
  home,
  thread,
};
