# Services follow T3

The notifier, the digest and the gateway run on bob beside T3. Each reads where T3 listens from
T3's own runtime file before every connect (`tailnet/origin.ts`), so when T3 moves to another
address or port they follow it with nobody in the loop and no restart. While one cannot reach T3,
it logs why once per change of reason, its `GET .../v1/status` says so, and after a restart's
worth of time (30 s) the phone page names it, since when, what goes missing, and the one thing
to do. `scripts/services.sh status` and `scripts/deploy.sh` read the same statuses.

## Sub-features

- `services-follow`: a service whose unit sets `T3_RUNTIME_FILE` reads T3's origin from that file
  before every connect. `T3VEN_T3_ORIGIN` pins one to a T3 elsewhere; `VITE_T3_ORIGIN` pins a dev
  checkout or a journey's fake when no runtime file is named.
- `services-log`: `t3: live`, `t3: lost`, and `t3: cannot connect, <kind>: <origin>: <what came back>`
  once per new reason, never a line per attempt.
- `services-status`: `GET /even/v1/status`, `/digest/v1/status`, `/t3po/v1/status` answer
  `{t3, t3ForMs, t3Problem}`, open to the tailnet, counts only.
- `services-page`: the phone page's `Services on <server>` card, one row per service lost or silent
  for 30 s or more. Absent while every service holds T3.
- `services-deploy`: `scripts/deploy.sh` fails with `HAS NO T3` when a service answers without T3
  (`scripts/deploy.test.ts`); `scripts/services.sh install` removes T3's address from an old env file.

## How to get to it (user POV)

- Pocket or the Even app: Settings (the phone page). The card shows only while a service is lost.
- On bob: `scripts/services.sh status` prints `answers; holds T3` or `answers; has NO T3 for ...`.

## Driving it with verify.ts

Run `bun scripts/verify.ts run services`.

Preconditions:

- Pocket, fake scenario `finished`, the dev session. The journey starts a second fake as "bob's
  T3" on a free port, writes a runtime file naming it, and starts the three services with only
  `T3_RUNTIME_FILE` to find it and `XDG_CONFIG_HOME` in a temp folder. The journey's fake mounts
  them at `/even`, `/digest` and `/t3po/v1/status` (`--serve`), as Tailscale Serve does on bob.

- **Live.** Every status says `live`. Settings shows no `lost T3`. Shot `services-live`.
- **T3 stops.** Every status says `unreachable` at the old port. After 30 s Settings shows
  `Services on 127.0.0.1` (the dev session is named by its host), `The notifier lost T3 at ...`, `Nothing answers at T3's address`, the
  digest and the gateway likewise. Shot `services-lost`.
- **T3 is back on another port.** The runtime file names the new port. Every status says `live`
  with no problem, and each service's log shows one start, two `t3: live` and one
  `cannot connect` line. Settings drops the card. Shot `services-back`.

## Gotchas

- The page reads the statuses every 15 s and waits 30 s before naming a service, so the lost
  card takes 30 to 45 s to show. A shorter wait would flash it on every T3 restart.
- A service the T3 machine does not run (a 404 at its mount) is left off the card. Through
  Tailscale Serve on bob, a stopped service answers 502 and shows as `stopped answering`.
- The services' links to other machines are not on the card: a linked machine out of reach is
  asleep by design, and the Machines card already says since when.
