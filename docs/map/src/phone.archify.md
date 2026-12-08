# The maps, on a phone {#phone}

The HUD is one pure kernel. It runs in the Even app for the glasses and in a browser as pocket. It talks to T3 Code and two services on bob over one tailnet name. Android reaches T3 only through the gateway.

- Over the tailnet the operator's login is the key. A T3 token and the ear's secret are the fallback.[](source:trust)
- Five services on bob run as user units on 127.0.0.1, behind Tailscale Serve.[](source:units)
- 28 guesses each have a fallback that works today.[](source:assumptions)

@answer scope="main at commit a8d3961, 2026-12-08. The diagrams with the same facts are on the other maps."
@meta locale=en repo_url=https://github.com/willgosnold/t3ven-realities.git repo_revision=a8d3961817cddd37613a428732adcd0bead145f7
@source trust title="tailnet/trust.ts: the login is the key" path=tailnet/trust.ts lines=1:6
@source units title="scripts/services.sh install" path=scripts/services.sh lines=31:63
@source assumptions title="docs/ASSUMPTIONS.md" path=docs/ASSUMPTIONS.md lines=17:48
@source ear title="The ear's final and correction" path=ear/serve.ts lines=160:187
@source say title="The say driver" path=src/app/drivers.ts lines=116:127

## What each arrow carries {#arrows}

| From, to | Carries |
| --- | --- |
| HUD to pocket | `POST /t3ven/v1/session` with the tailnet login; back comes a T3 token: read and operate, 30 days |
| HUD to T3 Code | WSS and HTTPS on `/`, that T3 token, or one paired with a code |
| HUD to ear | WSS on `/ear`, the tailnet login, else the ear's secret |
| HUD to digest | Server-sent events on `/digest`, the login or the T3 token |
| Even app to notifier | A poll of `/even/notify` every 60 s with the tailnet login, since a poll takes alerts; no secret, Funnel refused |
| Browser to pocket | `GET /t3ven/pocket.html`, no auth, no token in the page |
| Android to gateway | HTTPS on `/t3po`, the tailnet login, else the gateway's secret |
| Gateway to T3 Code | The `t3ven-gateway` token: read and operate, 365 days |
| Notifier, digest to T3 | Read-only tokens, 365 days |
| Ear, digest to Claude | `claude -p` on bob, no tools |

## A spoken message {#spoken}

@list ordered=true
| Hold, or tap Talk. The voice screen opens and the strip names the destination. |
| The HUD opens `/ear` with the tailnet login or the ear's secret, the hints and the thread's last lines. The ear merges in the lexicon. |
| Mic frames stream to the ear. Partials come back every 300 ms. |
| Let go, tap, or 2 s of silence ends it. The final arrives with names snapped. |
| Haiku corrects the final. It lands in place only within 1.5 s. |
| Tap sends the words as said, with `message.dispatch`. The strip says Steered, Started or Queued. |
| The agent's turn ends. The card shows the reply's first lines and T3's suggested reply. |
| The digest service writes four lines with Sonnet. The card swaps to them. |

## What runs on bob {#bob}

| Unit | Port, path, T3 session |
| --- | --- |
| `t3ven-ear` | 8765, `/ear`, no T3 session |
| `t3ven-notify` | 8791, `/even`, `t3ven-notify` read |
| `t3ven-pocket` | 8792, `/t3ven`. Two jobs: serves `dist/`, rebuilt at start, and issues device sessions with the `t3` CLI |
| `t3ven-gateway` | 8793, `/t3po`, `t3ven-gateway` read and operate |
| `t3ven-digest` | 8794, `/digest`, `t3ven-digest` read |
| `t3ven-lexicon` | Timer at 04:00, the notifier's read token |

`scripts/deploy.sh` pulls, installs and restarts only the services whose code or unit changed, waits until each answers, and rebuilds the APK and the maps only when `android/` or `docs/map/src` changed; `--dry-run` prints the plan. `scripts/services.sh install` alone restarts all five. `scripts/services.sh remove` deletes the units and prints the sessions, env files and secrets left, with the command that ends each.

## Where the models run {#models}

| Model | Default, where to change it |
| --- | --- |
| Speech, in the ear | Parakeet v2 finals; Models, Voice engine. Speech to text may pick T3 Code's own instead; the ear by default |
| Correction | Haiku 5.5 low; Models, Voice correction |
| Digest | Sonnet 5.5 low; Models, Card summaries (model and effort) |
| T-3PO | Opus 5.5 medium, full access; Models, T-3PO model |
| T3's suggestion | T3 Code's own; T3 Code Settings, Labs |
| Partials, end of speech, lexicon probe | Moonshine, Silero VAD, Piper voices; no choice, reported by the ear on Models' Fixed line |

## What is unproven {#unproven}

| Part | Guesses, and what saves each |
| --- | --- |
| G2 display | 7: rest settings, ASCII, one brightness level, text only |
| Paint path | 4: text menus and slow pacing by switch |
| Gestures | 4: Talk rows, silence ends a take, firmware lists |
| Even app and phone | 4: cold-start restore, pair again, phrases in memory, the pairing form |
| Tailnet and network | 3: secrets and codes, pocket in the browser, first lines |
| Alerts | 3: Even Hub notifications, ntfy, Android, allowing the poll's origin on pocket's Settings |
| Pocket | 3: the simulator is the reference |
| Ear | 2: synthetic voices measured mostly wrong, real corrections outrank them; the ear stays the default speech |
| Android | 4: typing, reconnect on open, paste the pair link, polling |
