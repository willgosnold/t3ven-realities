# Notifications

The notifier (`scripts/notify-watch.ts`, a service on bob) watches T3 and, when a thread finishes,
fails or asks, offers one card to the Even app's notify poll and counts it on the widget. The Even
app polls about every 60 s and shows the card on the glasses under this app's name.

## Sub-features

- `notify-card`: `POST /even/notify` offers `+ <project>: <title>` once a thread stops.
- `notify-ack`: a poll that sends back the card's id clears it.
- `notify-widget`: `GET /even/widget` says `1 to look at`, or `All clear`.
- `notify-ntfy`: with `NTFY_TOPIC` set, the same alert goes to ntfy (not driven here).

## How to get to it (user POV)

- Nothing to open: the Even app polls the notifier and shows the card while the operator is
  elsewhere. Install steps: `docs/GO-LIVE.md`.

## Driving it with verify.ts

Run `bun scripts/verify.ts run notify`.

Preconditions:

- Fake scenario `approval`: `api: migrate staging` waits for an OK.
- The journey starts the notifier against the fake on a free port, watching every thread.

- **Quiet.** A poll before anything stops answers `{"notification":{"available":false}}`.
- **Stop a thread.** On the glasses: the approval card, `Open`, `click`, choose `Allow`. The server logs `runtime-request.respond on migrate staging`.
- **Card.** The notifier logs `even-outbox`; a poll answers `available: true`, title `+ api: migrate staging`.
- **Widget.** `GET /even/widget` answers `1 to look at`.
- **Acknowledged.** A poll with that card's id answers `available: false`.
- **Proof.** `transcript.txt` holds each poll and its answer; `01-glasses-after-allow`; `.sim/notify.log`.

## Gotchas

- The notifier seeds itself from the first shell, so threads already waiting never alert.
  Something must stop after it starts.
- The journey stands in for the Even app's poll. Whether alerts arrive while the phone is
  locked is unverified (`docs/ASSUMPTIONS.md`).
