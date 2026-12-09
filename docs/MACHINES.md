# Machines

The glasses show the threads of every T3 server the operator runs, in one deck. Each T3 server
knows only its own threads, so the app holds a connection to each, and so do the digest and the
notifier on bob. Where a thread runs changes nothing about what the operator gets for it: the
machine is a fact on every card, never a tier of service. T-3PO alone lives on bob.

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
   screen reads one shell, and each thread carries its machine, the home one's included. Effects
   that act on a thread run on the client of the thread's machine (`src/app/drivers.ts`).
   Every card's strip names its machine, one machine or five; so do the card's menu, the thread
   screen, a peek, a Working row (`[elitebook]`) and the phone page's list of what T-3PO started.
5. A machine out of reach for 20 s is **asleep**: a `machine.gone` msg takes its cards out of the
   deck, and the phone page says since when. Its client keeps retrying, and its next shell brings
   the cards back with no peek.

The app asks bob for its machines when bob's socket goes live, on every wake, and every 5 minutes.
The gateway (`gateway/`, for T-3PO for Android) does the same with `createMachines`, on a session
the `t3` CLI issues it on bob, so the phone's deck mixes machines too and each card says its
machine (`machine` in `GET /v1/deck`). Only the service does this; a dev gateway sees bob alone.

## Why not T3's own forwarding

Read in T3's source at v0.1.15-nightly.20261206.5825 (`~/Projects/t3code` on bob):

| What the deck needs | Through bob to a linked machine |
|---|---|
| The thread list and its live changes | No. No shell over a link for a client. |
| One thread's live feed | Yes: `peerLinks.subscribeThread` (`PeerThreadRelay.ts`), plus history pages and items. |
| Send, steer, interrupt, answer, approve, settle, snooze | No WS method for a client. `PeerForwarding.ts` runs T3's MCP tools (read, interrupt, wait, and `call`) for an agent on bob, not for a client. |
| Move a thread to another machine | Not through bob: `threadHandoff.start` runs on the thread's own machine, over that machine's own links. |
| A session on the machine | Yes: `peerLinks.pairClient`, for a full-access link, "so the client can connect there itself". |

So the hub alone cannot fill the deck or act on a card. T3 Code's own client does the same mix:
`useConnectLinkedEnvironment` in `apps/web/src/state/linkedThreadView.ts` asks for a client
pairing through the linking environment, then pairs at the machine directly.

## The services on bob

The digest and the notifier reach every machine as the app does, through one module the app and
both services share: `createMachines` in `src/app/machines.ts`, given where links and credentials
come from. The services' side is `tailnet/fleet.ts`.

1. Each service holds a second session on bob, `t3ven-digest-machines` or `t3ven-notify-machines`
   (`scripts/services.sh install` issues it once into the env file): `access:read` to list bob's
   links, `access:write` to ask a machine for a credential (`peerLinks.pairClient`, which requires
   it), and `orchestration:read`.
2. The credential carries every client scope that session holds, `access:*` included: T3 cannot
   narrow it when it is minted. The service redeems it at the machine with
   `scope=orchestration:read`, and T3 grants the intersection, so the session it keeps there can
   only read. `scripts/machines-real.ts` checks this on real T3 (`docs/ASSUMPTIONS.md`).
3. The sessions live in `~/.config/t3ven/digest-machines.json` and `notify-machines.json`, mode
   600. A session the machine turns away is traded for one fresh credential, then the machine is
   refused until the next refresh. A session at an address the link no longer lists pairs again.
4. A machine out of reach is asleep, not an error: its threads leave the service's view and it is
   tried again quietly. The services ask bob for its links every two minutes, so a machine linked
   after they start joins within two minutes, and one unlinked is dropped with its session.

The digest keys every digest by machine and thread, and the app asks the one service on bob about
any thread with its machine (`GET /v1/digest?threads=&machine=`, `docs/DIGEST.md`). A push from
the notifier ends with the thread's machine, bob's included: `+ rig: bench the new kernel  elitebook`.

## A thread T3 moves

Read in T3's source (`ThreadHandoff.ts`, `ThreadImportService.ts`): a move imports the thread on
the other machine under a new id, `thread:import:<hash of source machine, thread and move>`, and
starts a continuation turn there ("Continue where it left off"). The copy left behind keeps its id,
is not archived, and reads `handoff.state: departing`, then `departed` with the new thread's id.

So the deck sees two threads. It hides the departed copy (`continuesAs`) and a moved thread
before its first run there, and a screen open on the copy follows it to the new id
(`moves` in `src/hud/shell.ts`). The thread starts its continuation on arrival, so it leaves Now
for Working, naming its new machine, and comes back as a card, with a peek, when that turn stops.
The digest is keyed by machine, so the old machine's digest never leads the new card. Proven on
the fake (`machines-move`, `POST /fake/move`) and in `src/hud/machines.test.ts`; no real move.

## T-3PO across machines

T-3PO lives on bob and works on every machine.

- **It learns the machines from T3, each time.** Its instructions (v7, `src/t3po/prompt.ts`) name
  no machine. They send it to T3's `t3_environment_links`, which lists bob's links and probes each
  one when called (`PeerLinks.ts`: `reachable`, `unreachable`, `expired`), and to
  `t3_environment_read` for bob's own name. A link added, removed, or a machine that went to sleep
  since the last turn is what it acts on, with no Reset. The cost is one tool call on a request
  that involves a machine. Linked environments off on bob hides the tool, and T-3PO works on bob
  alone.
- **It launches where it is told.** On the machine the operator names; with none named, on bob
  when the project is there, else on the awake machine that has it. It passes that machine's
  `environmentId` to `t3_thread_launch`, which T3 forwards over bob's full-access link
  (`PeerForwarding.call`). An asleep machine starts nothing: it says so, and offers bob only when
  bob has the project too.
- **Its replies say where**: `Started: <title>` / `in <project> on <machine>`, `Undone: <title> on
  <machine>`, `Queued for <title> on <machine>`, status lines as `machine, project: title`.
- **Undo works on every machine.** `undoLaunches` (`src/t3po/undo.ts`) looks for threads made
  during T-3PO's latest run on every machine that still work, and proves each by T3's records:
  `senderThreadId` on a thread launched on bob, or T-3PO's own `t3_thread_launch` call and its
  result in T-3PO's transcript for one launched over a link. T3 stamps nothing of the sender on a
  launch over a link (only `linkOrigin`, which names bob, not the agent), so the second is the only
  proof there is. Each is stopped and archived on its own machine's client: the app's, or the
  gateway's for `POST /v1/t3po/undo`, which now says each thread's machine. The gateway reaches
  the machines through `startFleet` like the services, on a hub session that also holds
  `orchestration:operate` (`T3VEN_HUB_TOKEN` in `gateway.env`), since it acts on threads there.
- **Moving is the card's, not T-3PO's.** T3 moves a thread with `threadHandoff.start`, a client
  method on the thread's own machine. Its agent tool, `t3_thread_handoff`, only asks to move the
  caller's own thread, with a card its user accepts; no tool moves another thread. So a card's menu
  has `Move to <machine>` for each other machine in the deck (under the cursor rule: the menu never
  opens on it), and the gateway has `POST /v1/threads/:id/move {"to": "<machine>"}`. Both run
  `moveThread` (`src/t3/move.ts`): `threadHandoff.options` says where the thread can go and into
  which project, then `threadHandoff.start`. T3 moves the conversation, commits no remote has, and
  uncommitted and untracked files; ignored files stay. It refuses a thread that runs a turn, one
  with subagents still working, and a machine with no project of the same repository; the strip
  says why in a few words (`Stop it first`, `No project on bob`, `bob not linked`). Asked to move
  a thread, T-3PO points at the card's row. From there the deck treats it as any thread T3 moves
  (below): one card, which comes back from the new machine.
- **Moving from a laptop to bob needs the laptop to link to bob.** T3 moves only over the thread's
  own machine's links, so GO-LIVE step 16 links both ways.

- **A moved card shows the new machine's reply.** T3 imports the conversation as run-less
  history stamped with the old machine's clock (`importedHistory.ts`). A reply chosen by time alone
  shows that old text whenever the old machine's clock runs ahead, until something else nudges it.
  So a reply from a run on the thread's machine outranks imported history, whatever the times say
  (`src/t3/feed.ts`). `machines-move-row` runs the laptop's clock ten minutes behind bob's to
  keep that honest.

## What stays on bob

- **The ear** is unchanged. Names from every machine's threads reach it as hints.

## Per thread, bob or not

| Feature | A card from another machine |
|---|---|
| Summary (digest) | Yes, from the digest service on bob |
| Reply rows, T3's suggestion | Yes, from the thread's machine |
| Facts rows (PR, checks, size) | Yes, from that machine's shell |
| Merge, approve, answer, steer, interrupt, snooze, settle | Yes, on the app's session there |
| Voice to the thread | Yes |
| The ear's hints | Yes, every machine's names |
| Rest and peek | Yes; a machine's first shell after sleep does not peek |
| Notifications | Yes, naming the machine |
| T-3PO, its Undo | bob only, by design |

## The one-time step

Only the operator can do it, in T3 Code, once per machine (`docs/GO-LIVE.md`, step 16): turn on
Settings > Labs > Linked environments on bob and on the machine, then link bob to the machine at
full access in Settings > Connections. Nothing of ours runs on the machine. The packaged glasses
app reaches only origins listed in `app.json`, so a machine at a new address needs its origin
added there and a repack; pocket reaches any.

## Proven, and not

- Proven on fakes: `bun scripts/verify.ts run machines` and `machines-pocket` (one deck from two
  machines, each card naming its machine, the laptop's card leading with its digest, `Merge it`
  landing on the laptop only and its stop notifying with the laptop's name, the laptop asleep and
  back), `machines-move` and `machines-move-pocket` (a move with one card throughout),
  `machines-move-row` (the card's `Move to` row: a refused move, then a move from bob to the laptop
  whose clock runs behind), and `t3po-machines` (T-3PO starting work on the laptop by voice, its
  card and reply naming the laptop, Undo there). `gateway/machines.test.ts` runs the gateway
  against two fakes.
- Proven on real T3: `bun scripts/machines-real.ts` starts two throwaway T3 servers (the nightly,
  temporary homes and ports), links one to the other at full access, and runs the hub, the
  credential, the redeem and a live shell on the second. Then the digest and the notifier on the
  first get read-only sessions on the second, one Claude Haiku turn runs there, and its digest
  and its notification arrive. Last run: `docs/shots/machines/real-t3.txt`.
- Proven on real T3: `bun scripts/t3po-machines-real.ts` links two throwaway servers both ways,
  makes a T-3PO of its own on one, on Haiku, and has it start work on the other by name and by a
  project only there, Undo that, refuse with the other machine down and with the link removed;
  then moves a thread with uncommitted work across through `threadHandoff`, as the card's row does,
  and checks the file arrived. Last run: `docs/shots/t3po-machines/real-t3.txt`.
- Not proven: the operator's own machines. Whether bob links to elitebook is unknown, and whether
  elitebook's and the MacBook's T3 versions mint client credentials (`linkClientPairing`) is
  unknown; the phone says `Refused` with the reason if not. Seeing it needed a new link or a
  session on a real server, which this change did not make.
- Not proven: a laptop that really sleeps on the tailnet. The journeys stop a process on loopback.
  A sleeping peer may hang a connect for longer than a refused port, which delays `Asleep` and the
  return. A dead socket is found by the 20 s ping, so the cards leave within about 45 s. These are rows in `docs/ASSUMPTIONS.md`.
