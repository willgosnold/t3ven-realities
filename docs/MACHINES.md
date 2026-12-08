# Machines

The glasses show the threads of every T3 server the operator runs, in one deck. Each T3 server
knows only its own threads, so the app holds a connection to each.

## How it works

1. The app pairs with one server, the **home machine** (bob), as before.
2. bob's pocket service (`tailnet/machines.ts`, under `/t3ven/v1/machines`) asks bob's T3 for its
   links (`peerLinks.list`) and, for a machine the app has no session on, a one-time pairing
   credential minted by that machine over the link (`peerLinks.pairClient`). It answers only the
   operator over the tailnet, like the session route.
3. The app redeems the credential at the machine itself (`/oauth/token`, as a `t3 pair` code) and
   keeps the session in bridge storage (`t3ven.machines.v1`). A session the machine later turns
   away is traded for a fresh credential once.
4. One T3 client per machine (`src/app/machines.ts`). Its shell items reach the kernel tagged with
   the machine. The kernel keeps each machine's shell and merges them (`mergeMachines`), so every
   screen reads one shell, and each thread carries its machine. Effects that act on a thread run
   on the client of the thread's machine (`src/app/drivers.ts`).
5. A machine out of reach for 20 s is **asleep**: a `machine.gone` msg takes its cards out of the
   deck, and the phone page says since when. Its client keeps retrying, and its next shell brings
   the cards back with no peek.

The app asks bob for its machines when bob's socket goes live, on every wake, and every 5 minutes.

## Why not T3's own forwarding

Read in T3's source at v0.1.15-nightly.20261206.5825 (`~/Projects/t3code` on bob):

| What the deck needs | Through bob to a linked machine |
|---|---|
| The thread list and its live changes | No. No shell over a link for a client. |
| One thread's live feed | Yes: `peerLinks.subscribeThread` (`PeerThreadRelay.ts`), plus history pages and items. |
| Send, steer, interrupt, answer, approve, settle, snooze | No WS method for a client. `PeerForwarding.ts` runs T3's MCP tools (read, interrupt, wait, and `call`) for an agent on bob, not for a client. |
| A session on the machine | Yes: `peerLinks.pairClient`, for a full-access link, "so the client can connect there itself". |

So the hub alone cannot fill the deck or act on a card. T3 Code's own client does the same mix:
`useConnectLinkedEnvironment` in `apps/web/src/state/linkedThreadView.ts` asks for a client
pairing through the linking environment, then pairs at the machine directly.

## What stays on bob

- **T-3PO** lives on bob and starts work on bob. To launch on another machine it would pass that
  machine's `environmentId` to `t3_thread_launch`, which T3 already forwards over bob's
  full-access link (`PeerForwarding.ts`). It would need the machines' names and ids in its
  instructions, and its Undo would need to stop and archive threads on that machine: through the
  app's client there, or T3's forwarded `t3_thread_interrupt`. Not in this change.
- **The digest** reads bob's threads only. A card from another machine leads with its reply's
  first lines, as every card does when the digest is down. Reaching the digest's inputs elsewhere
  means a session and a shell watch per machine on the digest service: not cheap, not done.
- **The ear** is unchanged. Names from every machine's threads reach it as hints.
- **The notifier** watches bob only. Another machine's stop does not notify; on the glasses it
  peeks like any other while the app runs.

## The one-time step

Only the operator can do it, in T3 Code, once per machine (`docs/GO-LIVE.md`, step 16): turn on
Settings > Labs > Linked environments on bob and on the machine, then link bob to the machine at
full access in Settings > Connections. Nothing of ours runs on the machine. The packaged glasses
app reaches only origins listed in `app.json`, so a machine at a new address needs its origin
added there and a repack; pocket reaches any.

## Proven, and not

- Proven on fakes: `bun scripts/verify.ts run machines` and `machines-pocket` (one deck from two
  machines, `Merge it` landing on the laptop only, the laptop asleep and back).
- Proven on real T3: `bun scripts/machines-real.ts` starts two throwaway T3 servers (the nightly,
  temporary homes and ports), links one to the other at full access, and runs the hub, the
  credential, the redeem and a live shell on the second. Last run: `docs/shots/machines/real-t3.txt`.
- Not proven: the operator's own machines. Whether bob links to elitebook is unknown, and whether
  elitebook's and the MacBook's T3 versions mint client credentials (`linkClientPairing`) is
  unknown; the phone says `Refused` with the reason if not. Seeing it needed a new link or a
  session on a real server, which this change did not make.
- Not proven: a laptop that really sleeps on the tailnet. The journeys stop a process on loopback.
  A sleeping peer may hang a connect for longer than a refused port, which delays `Asleep` and the
  return. A dead socket is found by the 20 s ping, so the cards leave within about 45 s. These are rows in `docs/ASSUMPTIONS.md`.
