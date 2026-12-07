# Notifications: a tap on the shoulder when an agent is done

The operator fires off a task and wants to hear about it only when it finishes, fails or asks.
The app's page sleeps when the phone locks, so the alert must come from outside the page.
Recommendation: Even Hub's own Notifications, fed by a small notifier on bob.
**Fact** means read in a source or measured here. **Inference** means not.

## 1. The Even platform

- **Fact.** The SDK has no background, push, wake or notify call. Its method list is
  `node_modules/@evenrealities/even_hub_sdk/dist/index.d.ts:7-40`. Lifecycle is only
  `FOREGROUND_ENTER/EXIT` and two exit events (`:875-878`).
- **Fact.** "WebView is suspended on background; in-flight requests stall"
  (https://hub.evenrealities.com/docs/reference/faq). No keep-alive is documented
  (https://hub.evenrealities.com/docs/build/background-lifecycle). **Inference:** a live socket
  in our page is not an alert path.
- **Fact.** Even Hub Notifications (https://hub.evenrealities.com/docs/build/notifications): the
  Even app on the phone POSTs `{receivedIds}` to our `notify.endpoint` at least every 60 s, and
  we return one `{notification:{available,id,title,description}}`. Title is cut at 100 chars and
  body at 1,000. The glasses show our app name as the source. It needs Even app 2.5.0+, SDK
  0.0.16+, a Widget, an installed Private build (QR preview never delivers), and the user's
  opt-in. Delivery waits while the glasses are "starting or running a Plugin experience". What a
  tap does is not documented.
- **Fact.** `evenhub pack` 0.3.1 rejects a plain-http notify endpoint ("expected an absolute
  HTTPS URL"). bob already serves tailnet HTTPS with a `ts.net` certificate (`tailscale serve`).

## 2. Android notification mirroring

- **Fact.** The Even app forwards phone notifications over Bluetooth. Each app is turned on under
  Sources > Mobile apps once it has sent one notification. "Don't disturb other features" holds
  pop-ups during full-screen features
  (https://support.evenrealities.com/hc/en-us/articles/14274501482639-Notifications).
- **Fact.** On a Pixel most notifications arrived, Telegram arrived late, and a tap dismisses
  (https://9to5google.com/review-even-realities-g2-smart-glasses/). No source gives text limits,
  DND behaviour, or behaviour over a running plugin.

## 3. What T3 Code already sends (v0.1.15-nightly.20261206.5825)

- **Fact.** T3 pushes finished, failed, approval and input to its Android app via its hosted
  relay and FCM (`apps/server/src/relay/AgentAwarenessRelay.ts:545-573`,
  `infra/relay/src/agentActivity/FcmClient.ts:125`). The text is `title = threadTitle`,
  `body = "<status>: <projectTitle>"` (`infra/relay/src/agentActivity/agentActivityPayloads.ts:112-113`).
  It never carries the reply.
- **Fact.** It needs a T3 Connect sign-in and the secrets in `apps/server/src/cloud/config.ts:15-18`.
  bob has none, so it is off here. Alerts older than 2 minutes are dropped (`agentActivityAlerts.ts:14`).
- So T3 says that a thread is done, not what it did. Adding the reply means changing T3's relay.

## 4. Our notifier (prototype: `notify/`, `scripts/notify-*.ts`)

`scripts/notify-watch.ts` reads the shell stream the HUD uses. `notify/core.ts` alerts when a
thread enters `completed` or `failed` or gets a new pending request. The text is the reply's
`HUD:` block, else its first line, or the question itself. The watcher serves `POST /even/notify`
and, with `NTFY_TOPIC` set, also publishes to ntfy. Runs on demo threads (`docs/research/notify-run.md`):
- ntfy: `Notifier demo done\nNothing to review`, sent 73 ms after completion (bob side, one
  sample), and `Should the notifier demo use green or amber?` for a question.
- Even: the card repeats until its id returns in `receivedIds`, then clears.
- **Fact.** Android ntfy never uses ntfy.sh for a self-hosted server (https://docs.ntfy.sh/config/).

| Route | Text on the glasses | Delay | Needs | Over another plugin |
|---|---|---|---|---|
| Even Hub Notifications | our title and HUD lines, our app name | up to 60 s | private build, tailnet HTTPS, Even app 2.5.0+ | held (fact) |
| ntfy on bob, mirrored | same text, as "ntfy" | seconds (inference) | ntfy app, Tailscale always on | unknown |
| T3 Connect, mirrored | thread title, "Done: project" | seconds | Connect sign-in, T3 app | unknown |

## Recommendation

Use Even Hub Notifications, fed by `scripts/notify-watch.ts` on bob. It is the platform's own
route for this job: our name, our text, no extra phone app, nothing off the tailnet. A 60 s delay
suits "tell me when it's done", and when our own app is open the HUD already shows the thread.
If the hardware test fails, switch to ntfy. It uses the same watcher.

## Confirm on the phone and glasses (five minutes)

Unknown until tried: delivery while locked, what a tap does, and behaviour over another plugin.
1. On bob: `tailscale serve --bg --https=8444 http://127.0.0.1:8791`, then
   `bun scripts/notify-watch.ts` (demo threads only; `T3VEN_NOTIFY_ALL=1` for all).
2. `bun scripts/notify-pack.ts`, then `evenhub upload <printed .ehpk>`. Install it from Developer
   hub > In development, open it once and allow notifications.
3. Lock the phone and run `bun scripts/notify-demo.ts finish`. Expect `+ t3ven demo...` and two
   lines on the glasses within 60 s.
4. Open another plugin, run the demo again, and note when the card shows. Tap the card.
