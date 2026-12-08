// Development only: `?menus=list` or `?menus=text` on the app's page paints menus that way, so a
// journey, the contact sheet or a hand in the simulator can drive either path. A build ignores it.
import type { Menus, Profile } from "./profile.ts";

export function devProfile(base: Profile): Profile {
  const menus = import.meta.env.DEV ? new URLSearchParams(location.search).get("menus") : null;
  return menus === "list" || menus === "text" ? { ...base, menus: menus satisfies Menus } : base;
}
