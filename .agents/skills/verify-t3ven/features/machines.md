# Machines

One deck holds the threads of every T3 server the operator runs, and a card from any machine gets
what a card from bob gets. The app pairs with one (bob, the home machine). bob's pocket service
lists the machines bob's T3 links to and gets a one-time pairing credential from each over its
link (`tailnet/machines.ts`); the app redeems it at that machine and connects there itself
(`src/app/machines.ts`). The digest and the notifier on bob do the same with read-only sessions of
their own (`tailnet/fleet.ts`). Every card names its machine in the strip's aside, one machine or
two; Working rows end `[machine]`. Words, reads, stops and settles go to the card's own machine.
A machine out of reach for 20 s is asleep: its cards leave, and the phone page's Machines card
says since when. When it answers again its cards come back. A thread T3 moves keeps one card.

## Sub-features

- `machines-named`: every card names its machine, with one machine and with two.
- `machines-digest`: the laptop's card leads with the digest the service on bob wrote from the laptop's turn.
- `machines-notify`: a stop on the laptop notifies, and the push ends with `elitebook`.
- `machines-send`: `Merge it` on the laptop's card reaches the laptop's T3 only.
- `machines-asleep`: the laptop stops; its card leaves; the phone reads `Asleep since <time>`.
- `machines-back`: the laptop answers again; its card returns with no input; the phone reads `Connected`.
- `machines-move`: T3 moves the laptop's thread to bob; one card throughout, Working naming bob,
  then the card on bob.
- `machines-move-row`: `Move to <machine>` on a card. Refused with T3's reason in a few words
  (`No project on fake T3`); a move from bob to the laptop takes the card off bob and it returns
  from the laptop with the laptop's reply, though the laptop's clock runs behind bob's.
- `machines-refused`: a link below full access, a T3 too old, or an address outside `app.json`
  shows `Refused` with what to do (unit tests, `src/app/machines.test.ts`, `src/config/machines.test.ts`).
- `machines-services`: the services' sessions (first credential, refusal and one retry, asleep and
  back, a link added and removed): unit tests, `tailnet/fleet.test.ts`.

## How to get to it (user POV)

- Once, in T3 Code: Linked environments on (Settings > Labs) on bob and the other machine, then
  link bob to it at full access (Settings > Connections). `docs/GO-LIVE.md`, step 16.
- Then nothing: the next wake or cold start lists it, and its cards join Now. The digest and the
  notifier find it within two minutes.
- The phone page (pocket's Settings) has a Machines card under the server.

## Driving it with verify.ts

`bun scripts/verify.ts run machines` (simulator) and `machines-pocket` (pocket); `machines-move`
and `machines-move-pocket` for a move. Preconditions: none. Each journey starts the stub digest
(`digest: "stub"`, mounted on the fake at `/digest` as Tailscale Serve mounts it on bob), the
second fake as `elitebook` on a free port, and writes the fake bob's links file (`j.linksFile()`).
`machines` also starts the notifier with `T3VEN_HUB_TOKEN`.

- Start: `1/2 done ... api: fix the oauth`, the strip ending `fake T3` (`01-one-machine-named`).
- The laptop fake starts and bob links to it; a cold start. bob's fake logs
  `machines: a credential for env-elitebook` and `peerLinks.pairClient` for each service; the
  laptop logs `pair accepted for T3ven ...` and `for t3ven-digest with scope "orchestration:read"`.
- Now holds 3 cards. A bob card's strip ends `fake T3` (`02`). The laptop's ends `elitebook` and
  leads with its digest, `The new kernel is 4% faster than the old` (`03`). The phone's Machines
  card: `fake T3 Live`, `elitebook Connected` (`04`).
- On the laptop's card, tap, choose `Merge it`: the laptop logs
  `message to bench the new kernel: "Merge it"`, bob logs no `message to`, the strip says
  `Started`. The notifier logs `even-outbox` and the poll offers `+ rig: bench the new kernel  elitebook`.
- The laptop stops: within 45 s Now holds 2 cards and no `bench the new kernel` (`05`); the phone
  reads `elitebook Asleep since <time>` (`06`).
- The laptop starts again on the same port: within 45 s Now holds 3 cards and the laptop's card is
  back (`07`); the phone reads `elitebook Connected` (`08`).
- `machines-move`: on the laptop's card (`01-move-before`), `POST /fake/move` on the laptop. The
  glasses never show `n/4`. Working lists `api: bench the new kernel  [fake T3]` (`02`). When the
  continuation stops, the card is on bob (`03-move-after-on-bob`) and the deck holds it once.

**Move row** (`bun scripts/verify.ts run machines-move-row`, scenario `finished` on bob, `laptop`
on the laptop with `--skew -600`, its clock ten minutes behind bob's, which links back to bob
through a links file of its own):

- On the laptop's `rig: bench the new kernel` card, tap: the menu holds `Move to fake T3`, the
  cursor not on it (`move-01`). Choose it: the strip says `Moving`, then `No project on fake T3`
  (bob has no `rig`), bob logs no `import`, and the card stays (`move-02`).
- On bob's `api: fix the oauth redirect loop...` card, choose `Move to elitebook`: bob logs
  `move fix the oauth redirect loop...: departed as thread:import:...`, the laptop `import ... as
  thread:import:... from fake T3 into elitebook-proj-api`, the strip `Moved to elitebook`, the deck holds 3 again once the laptop's
  thread picks it up, and the card comes back naming `elitebook`
  with the laptop's reply, `picked up on elitebook.`, not the imported one (`move-03`). No card on
  bob holds it.

`bun scripts/machines-real.ts` proves the path against two throwaway real T3 servers (the nightly
under `~/.t3/runtime/versions`, temporary homes and ports): link at full access, the hub's list
and credential, the redeem, a live shell on the second; then the services' read-only sessions
there, one Claude Haiku turn, its digest and its notification. Its last run is in
`docs/shots/machines/real-t3.txt`.

## Gotchas

- The home machine's label is its session's server name: `fake T3` on the fake, T3's environment
  label for bob (`127.0.0.1` on the `.env.local` dev session, so the journey starts with `?dev=0`).
- The fake bob lists machines from `links.json` beside its log, read at every ask; `sim.ts up` and
  `pocket.ts up` delete it, so no other journey sees a machine.
- The services keep their sessions in files (`digest-machines.json` beside the digest settings,
  `NOTIFY_MACHINES_FILE`). A file from an earlier run names a laptop port that is gone; the rigs and
  the journey delete them.
- A cold start restores the screen and the card the operator was on, so a journey finds a card by
  swiping from the first one, not by its index.
- Pocket's strip aside ends `ear` while the open ear listens: match the label, not the line's end.
- The fake answers `threadHandoff.options` from its links file and each linked fake's `/api/projects`
  (a project matches by title). `threadHandoff.start` and `POST /fake/move` are one move: the copy
  goes `departing`, the other fake's `/fake/import` takes the conversation with this fake's times,
  as T3's import does, and the copy goes `departed`. Real T3 matches by repository and moves the git work too:
  `scripts/t3po-machines-real.ts` proves that on two throwaway servers.
- The app asks bob for its machines when the home socket goes live, on every wake, and every
  5 minutes; the services every 2 minutes (3 s in journeys, `T3VEN_MACHINES_REFRESH_MS`).
