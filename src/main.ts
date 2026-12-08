import { log, startApp } from "./app/start.ts";
import { evenSurface } from "./surface/even/index.ts";

void evenSurface(log)
  .then(startApp)
  .catch((e) => log(`fatal: ${String(e)}`));
