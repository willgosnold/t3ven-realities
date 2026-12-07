# Notifier run, 2026-12-07 23:41 UTC

Demo threads launched by `scripts/notify-demo.ts` (now the `finished` and `question` scenarios of `scripts/demo.ts`), watched by `scripts/notify-watch.ts`, pushed to a self-hosted ntfy 2.38.1 on bob (`100.81.1.81:8090`) started with `--upstream-base-url https://ntfy.sh`.

## Sent by the watcher (NOTIFY_LOG)

```jsonl
{"at":"2026-12-07T23:41:10.682Z","to":"http://100.81.1.81:8090/t3ven-demo-ca06cb77dc60","status":200,"alert":{"threadId":"thread:project:9a8e9658-6dac-4dcd-91e9-b4c506239f81:84736059-a8e5-483d-a489-56e9e6162649","moment":"finished","title":"t3ven demo research-notify-9af702cf1a804217: notify finish","project":"t3ven demo","key":"thread:project:9a8e9658-6dac-4dcd-91e9-b4c506239f81:84736059-a8e5-483d-a489-56e9e6162649:finished:2026-12-07T23:41:10.609Z"},"body":{"topic":"t3ven-demo-ca06cb77dc60","title":"+ t3ven demo: t3ven demo research-notify-9af702cf1a804217...","message":"Notifier demo done\nNothing to review","tags":["finished"],"priority":3}}
{"at":"2026-12-07T23:41:20.082Z","to":"http://100.81.1.81:8090/t3ven-demo-ca06cb77dc60","status":200,"alert":{"threadId":"thread:project:9a8e9658-6dac-4dcd-91e9-b4c506239f81:587c6ee9-0bf1-40fb-8669-4d20663aa0fd","moment":"asking","title":"t3ven demo research-notify-9af702cf1a804217: notify ask","project":"","key":"thread:project:9a8e9658-6dac-4dcd-91e9-b4c506239f81:587c6ee9-0bf1-40fb-8669-4d20663aa0fd:asking:runtime-request:provider:claudeAgent:provider-turn:provider-turn%3Aprovider%3AclaudeAgent%3Anative-turn%3Aturn%253Arun-attempt%253Arun%253Arun%25253Athread%25253Athread%2525253Aproject%2525253A9a8e9658-6dac-4dcd-91e9-b4c506239f81%2525253A587c6ee9-0bf1-40fb-8669-4d20663aa0fd%25253Aordinal%25253A1%253Aattempt%253A1:native-request:toolu_01CybnWaFrMjmfPhDdaUUwrM:a381b3c3-a401-492d-9eb2-7054f026e39c"},"body":{"topic":"t3ven-demo-ca06cb77dc60","title":"? t3ven demo research-notify-9af702cf1a804217: notify ask","message":"Should the notifier demo use green or amber?","tags":["asking"],"priority":4}}
{"at":"2026-12-07T23:41:36.677Z","to":"http://100.81.1.81:8090/t3ven-demo-ca06cb77dc60","status":200,"alert":{"threadId":"thread:project:9a8e9658-6dac-4dcd-91e9-b4c506239f81:587c6ee9-0bf1-40fb-8669-4d20663aa0fd","moment":"finished","title":"t3ven demo research-notify-9af702cf1a804217: notify ask","project":"t3ven demo","key":"thread:project:9a8e9658-6dac-4dcd-91e9-b4c506239f81:587c6ee9-0bf1-40fb-8669-4d20663aa0fd:finished:2026-12-07T23:41:36.609Z"},"body":{"topic":"t3ven-demo-ca06cb77dc60","title":"+ t3ven demo: t3ven demo research-notify-9af702cf1a804217...","message":"Green.","tags":["finished"],"priority":3}}
```

## Received by a subscriber on the self-hosted topic (stand-in for the phone)

```jsonl
{"id":"i6AugzNPnL89","time":1796686861,"event":"open","topic":"t3ven-demo-ca06cb77dc60"}
{"id":"9wb8QdmDlpCX","time":1796686870,"expires":1796730070,"event":"message","topic":"t3ven-demo-ca06cb77dc60","title":"+ t3ven demo: t3ven demo research-notify-9af702cf1a804217...","message":"Notifier demo done\nNothing to review","priority":3,"tags":["finished"]}
{"id":"5rmK7vRyGt7X","time":1796686880,"expires":1796730080,"event":"message","topic":"t3ven-demo-ca06cb77dc60","title":"? t3ven demo research-notify-9af702cf1a804217: notify ask","message":"Should the notifier demo use green or amber?","priority":4,"tags":["asking"]}
{"id":"WAnLplzxpd2h","time":1796686896,"expires":1796730096,"event":"message","topic":"t3ven-demo-ca06cb77dc60","title":"+ t3ven demo: t3ven demo research-notify-9af702cf1a804217...","message":"Green.","priority":3,"tags":["finished"]}
{"id":"CQbEOGVKdYPS","time":1796686906,"event":"keepalive","topic":"t3ven-demo-ca06cb77dc60"}
```

## Received at ntfy.sh on the hashed upstream topic (all that leaves bob)

```jsonl
{"id":"Gel9vrVVU3z9","time":1796686862,"event":"open","topic":"e6654f5e0711dd1429f547a35f891c0f3387602de589fc0e6234f4e28cbead90"}
{"id":"2aVWnFQrQWTJ","time":1796686870,"event":"poll_request","topic":"e6654f5e0711dd1429f547a35f891c0f3387602de589fc0e6234f4e28cbead90","message":"New message","poll_id":"9wb8QdmDlpCX"}
{"id":"XSiWa9LeCQqR","time":1796686880,"event":"poll_request","topic":"e6654f5e0711dd1429f547a35f891c0f3387602de589fc0e6234f4e28cbead90","message":"New message","poll_id":"5rmK7vRyGt7X"}
{"id":"WyO5T5N1WwpP","time":1796686896,"event":"poll_request","topic":"e6654f5e0711dd1429f547a35f891c0f3387602de589fc0e6234f4e28cbead90","message":"New message","poll_id":"WAnLplzxpd2h"}
{"id":"fnsG9neOmPZH","time":1796686907,"event":"keepalive","topic":"e6654f5e0711dd1429f547a35f891c0f3387602de589fc0e6234f4e28cbead90"}
```

## Even Hub notify route, 2026-12-07 23:47 UTC

Same watcher, no ntfy. The Even app's poll is simulated with curl: `POST /even/notify` with the documented headers, then a retry, then an acknowledgement.

```jsonl
{"at":"2026-12-07T23:46:39.945Z","route":"even-poll","recipient":"demo-recipient","receivedIds":[],"reply":{"notification":{"available":false}}}
{"at":"2026-12-07T23:46:43.727Z","route":"even-outbox","alert":{"threadId":"thread:project:9a8e9658-6dac-4dcd-91e9-b4c506239f81:0af6122a-a6d9-4c53-96a1-90f3fe08515b","moment":"finished","title":"t3ven demo research-notify-9af702cf1a804217: notify finish","project":"","key":"thread:project:9a8e9658-6dac-4dcd-91e9-b4c506239f81:0af6122a-a6d9-4c53-96a1-90f3fe08515b:finished:2026-12-07T23:46:43.674Z"},"push":{"title":"+ t3ven demo research-notify-9af702cf1a804217: notify finish","message":"Notifier demo done\nNothing to review","tags":["finished"],"priority":3}}
{"at":"2026-12-07T23:46:44.315Z","route":"even-poll","recipient":"demo-recipient","receivedIds":[],"reply":{"notification":{"available":true,"id":"t3ven-bbb4fa75-1","title":"+ t3ven demo research-notify-9af702cf1a804217: notify finish","description":"Notifier demo done\nNothing to review"}}}
{"at":"2026-12-07T23:46:44.351Z","route":"even-poll","recipient":"demo-recipient","receivedIds":[],"reply":{"notification":{"available":true,"id":"t3ven-bbb4fa75-1","title":"+ t3ven demo research-notify-9af702cf1a804217: notify finish","description":"Notifier demo done\nNothing to review"}}}
{"at":"2026-12-07T23:46:44.358Z","route":"even-poll","recipient":"demo-recipient","receivedIds":["t3ven-bbb4fa75-1"],"reply":{"notification":{"available":false}}}
```
