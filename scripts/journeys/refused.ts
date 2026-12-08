// A page bob refused, allowed from pocket's Settings: a page on an origin nobody listed (the Even
// app's, on the day the glasses arrive) asks for a session with the operator's login and is
// refused. Pocket, opened afterwards, says so on its Settings with one tap to allow it; the
// fake's own tailnet.json gains the origin, and the same request then gets a session.
import type { Journey } from "../lib/journey.ts";

const EVEN = "https://even.example";

export const refused: Journey = {
  feature: "pairing",
  surface: "pocket",
  scenario: "finished",
  query: "dev=0",
  tailnet: "you@example.com",
  async run(j) {
    await j.see(/^1\/2 +done/);
    const claim = () => fetch(`${j.fakeOrigin()}/t3ven/v1/session?for=glasses`, { method: "POST", headers: { origin: EVEN } });
    j.note(`> a page from ${EVEN} asks for a session`);
    const first = await claim();
    if (first.status !== 401) throw new Error(`the unlisted page got ${first.status}, not 401`);
    await j.server(/session: refused a page from https:\/\/even\.example/);
    await j.reload();
    await j.see(/^1\/2 +done/);
    await j.tapPhone("Settings");
    await j.seePhone(/fake T3 refused a page from https:\/\/even\.example\. Allow it\?\s*1 time, last at [^,]+, asking to pair\./);
    await j.phoneShot("pocket-refused");
    await j.tapPhone("Allow it");
    await j.server(/tailnet: allowed https:\/\/even\.example/);
    await j.seePhone(/^(?![\s\S]*refused a page)[\s\S]*Connected over your tailnet/);
    await j.phoneShot("pocket-allowed");
    j.note(`> the same page asks again`);
    const again = await claim();
    if (again.status !== 200) throw new Error(`the allowed page got ${again.status}, not 200`);
    await j.server(/session: issued t3ven-glasses-fake-phone/);
  },
};
