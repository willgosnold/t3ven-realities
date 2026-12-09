# Notifications

The notifier (`scripts/notify-watch.ts`, a service on bob) watches T3 and, when a thread finishes,
fails or asks, offers one card to the Even app's notify poll and counts it on the widget. The Even
app polls about every 60 s and shows the card on the glasses under this app's name.

## Sub-features

- `notify-card`: `POST /even/notify` offers `+ <project>: <title>  <machine>` once a thread stops; with
  several waiting, one card `N threads need a look`.
- `notify-ack`: a poll that sends back the card's id clears it.
- `notify-trust`: only the operator's login, as Tailscale Serve adds it, may poll, since a poll
  takes alerts. Any other poll answers 401, logs `even-poll-refused` with the reason (and the
  origin to add to `tailnet.json`), and takes nothing.
- `notify-widget`: `GET /even/widget` says `1 to look at`, or `All clear`. It counts one alert per
  thread, the latest, and only threads that still wait: one settled, archived, snoozed or working
  again since its alert drops out before the next poll or widget read.
- `notify-ntfy`: with `NTFY_TOPIC` set, the same alert goes to ntfy (not driven here).

## How to get to it (user POV)

- Nothing to open: the Even app polls the notifier and shows the card while the operator is
  elsewhere. Install steps: `docs/GO-LIVE.md`.

## Driving it with verify.ts

Run `bun scripts/verify.ts run notify`.

Preconditions:

- Fake scenario `approval`: `api: migrate staging` waits for an OK.
- The journey starts the notifier against the fake on a free port, watching every thread, with
  `T3VEN_TAILNET_FILE` at `.sim/notify-tailnet.json` naming the login its polls send.

- **Quiet.** A poll before anything stops answers `{"notification":{"available":false}}`.
- **Stop a thread.** On the glasses: the approval card, `Open`, `click`, choose `Allow`. The server logs `runtime-request.respond on migrate staging`.
- **Stray poll.** A poll with no login answers 401, and the notifier logs `even-poll-refused ... no tailnet login ... "waiting":1`.
- **Card.** The notifier logs `even-outbox`; a poll answers `available: true`, title `+ api: migrate staging  fake T3` (every push ends with its machine). It is the `finished` alert: the approval was pending before the notifier started.
- **Widget.** `GET /even/widget` answers `1 to look at`.
- **Acknowledged.** A poll with that card's id answers `available: false`.
- **Proof.** `transcript.txt` holds each poll and its answer; `01-glasses-after-allow`; `.sim/notify.log`.

## Gotchas

- The notifier seeds itself from the first shell, so threads already waiting never alert.
  Something must stop after it starts.
- Dropping alerts that stopped waiting is unit-tested in `notify/core.test.ts`, not journeyed.
- The journey stands in for the Even app's poll, with the header Serve would add. Whether the
  real poll carries the operator's login is unverified (`docs/ASSUMPTIONS.md`). Whether alerts arrive while the phone is
  locked is unverified (`docs/ASSUMPTIONS.md`).
