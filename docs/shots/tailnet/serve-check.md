# The tailnet key on bob, through a real Tailscale Serve path

2026-12-08, Tailscale 1.104.6 on bob. A temporary path, `/t3ven-test-a6b36dd4`, proxied to my own
instances on 127.0.0.1:18799 and was removed after. Every request came from bob's own tailnet
address (100.81.1.81) to `https://bob.tail3b824a.ts.net/t3ven-test-a6b36dd4`. No live service
was touched. Tokens are left out.

## 1. What Serve adds

A header echo, called with forged `Tailscale-User-Login: evil@example.com` and
`Tailscale-Funnel-Request: ?1`. What reached the echo:

    path                  /x                      (Serve strips the mount path)
    tailscale-user-login  willgosnold@github      (the forged login was replaced)
    tailscale-funnel-request                      (absent: the forged one was stripped)
    x-forwarded-for       100.81.1.81

This matches `addTailscaleIdentityHeaders` in `ipn/ipnlocal/serve.go` at v1.104.6. It deletes every
incoming `Tailscale-User-*` and `Tailscale-Funnel-Request` header. It sets `Tailscale-Funnel-Request: ?1`
for Funnel and returns. It sets the login only for an untagged node (Tailscale's docs: Serve headers,
not for Funnel, not for tagged devices, and set for users a node is shared with, so the login
must be compared).

## 2. Pocket's session route (`bun scripts/serve-dist.ts --port 18799 --label t3ven-test-a6b36dd4`)

    POST 127.0.0.1:18799/t3ven/v1/session (no Serve)            401 not the operator on the tailnet
    POST through Serve, Origin: https://evil.example              401
    POST through Serve, no Origin                                 200 {login: willgosnold@github,
                                                                      label: t3ven-test-a6b36dd4-pocket-bob, sessionId: f48ee79a-...}
    GET  /api/auth/session on T3 with that token                  authenticated, scopes orchestration:read, orchestration:operate

The session was revoked at once (`t3 auth session revoke f48ee79a-...`).

## 3. The ear (`EAR_SECRET=<random> bun ear/main.ts --port 18799 --no-revise`)

    ear-check through Serve with a wrong secret      final "Run the tests again and commit if they pass." (release->final 391 ms)
    ear-check to 127.0.0.1 with the same secret      unauthorized (close 4401)
    GET whoami through Serve / direct                 {"login":"willgosnold@github"} / 401
    POST corpus through Serve, Origin evil.example    401
