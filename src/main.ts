import { log, startApp } from "./app/start.ts";

void startApp().catch((e) => log(`fatal: ${String(e)}`));
