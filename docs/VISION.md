# Vision

t3ven-realities is the fastest way to stay in the loop with T3 Code agents when you are not at
the keyboard. It runs on Even Realities G2 glasses with the R1 ring.

## Thesis: attention, not chat

The desk is for reading and writing. The glasses are for the moments in between. This is not a
small chat client. It is built for one operator, who runs every agent in full access. Agents
almost never stop to ask permission. They finish, they fail, or they ask a question. So every
screen answers one of three questions:

1. **What happened?** Glance. What finished, what failed and what is asking comes first.
2. **What did it do?** The outcome in four lines, before anything else.
3. **What next?** Hold and speak. Steer it, answer it, or start new work.

A feature that serves none of the three does not ship.

Approvals are rare here. They work, plainly, and get no polish. If one shows up it is allowed
to be clumsy.

## Interaction grammar

One gesture has one meaning on every screen. Temple and ring send the same gestures.

| Gesture | Meaning |
|---|---|
| Tap | Yes. Go deeper, or do the highlighted thing. |
| Double tap | No. Back, cancel. On the home screen it exits. |
| Scroll | Move the selection or the page. |
| Hold | Talk. Release ends it. The screen decides where the words go. |

Hold routes by context: on a thread it messages that thread, on a question it answers it, on
home it goes to T-3PO, the concierge thread that starts new work. Words that start with "Hey
T-3PO" go to T-3PO from any screen, and where the mic can stay open the awake display hears them
with no hold at all (`docs/WAKE.md`). Tap-then-hold belongs to the
system menu, so nothing uses it. Whether a plain hold reaches an app on real glasses is not yet
known, so talking always has a tap path as well, and recording never depends on the release. Head gestures (nod yes, shake no) are an idea not yet
tried (`docs/SPECS.md`, Labs).

Status glyphs are ASCII and fixed: `?` asks a question, `+` finished with a result the operator
has not seen, `x` failed, `>` working, `!` waiting for an approval (rare), two spaces for idle.

## Taste rules

- Lead with the outcome. Never open on a wall of text.
- Two gestures from wake to the outcome of the thread that matters most.
- Voice is the main input. Anything that takes more than one tap should be sayable.
- Steering is first class. The operator can redirect a working agent the moment the thought
  arrives: open the thread, hold, speak. The words land in the running turn. They never wait in
  a queue for the turn to end.
- Input gets visible feedback at once. Never wait on the network to acknowledge a tap.
- Nothing destructive without a visible confirm. Reads never ask.
- No settings on the glasses. Settings live on the phone page of the app.
- After you resolve something, the HUD moves you to the next thing that needs you, or says
  "All clear".
- Ship less, ship better. A rough feature is cut, not merged.

## Screens

- **Now** (home). The threads waiting for the operator, one card at a time, and a count, from
  every machine; every card names its machine. A tap
  opens the card's menu: send T3 Code's suggested reply, answer or open, talk, move it to another
  machine, snooze, settle. After
  the last card, the base card says how many agents work and lists them under **Working**.
- **Thread**. Live ticker of what the agent is doing, then its latest reply, outcome first, paged
  when it is long.
- **Decision**. An agent's question with its choices. Approvals get a plain list.
- **Actions**. Talk, interrupt while it works, quick replies, settle.
- **Voice**. Listening, then the transcript, then confirm.
- **T-3PO** has no screen of its own. Speak on Now and the concierge thread starts the work in
  the right project, on the machine the words name, or the one that has the project. Its reply
  says where.

## Architecture decisions

1. **One loop.** State, messages, `update(state, msg)` returning new state and effects, and
   `view(state)` returning a page. All pure. Screens are modules in a registry and navigation is
   a stack. Effects run in drivers at the edge. See `docs/ARCHITECTURE.md` once the kernel lands.
2. **T3 is the backend.** The app speaks T3's own client protocol. No relay server for core
   features.
3. **Voice needs an ear.** The ear is a pluggable transcriber. The first one is a small local
   service next to the T3 server, private and free to run. It was built when the T3 Code source
   we read had no speech-to-text. T3 Code now has its own (`/ws/voice`, seen in
   v0.1.15-nightly.20261206). It sits behind the same port as a setting, and measured against
   ours it lost on the operator's voice and on names (`docs/EAR.md`), so the ear stays the default.
4. **Pairing at runtime.** No token baked into builds. The phone page pairs with a T3 server and
   stores the session.
5. **The operator's words go as said.** No working agent is asked to write for the HUD. A
   separate digest service writes each finished card's four lines, and the thread screen shows
   them first; suggested replies are T3 Code's own (`docs/DIGEST.md`).
6. **Labs.** Risky ideas live in `src/labs/`, off by default, and merge only with evidence.
   Current labs: a full-bitmap canvas renderer, the ear alone, and menus painted as text. Head
   gestures from the IMU are an idea not yet tried, with no lab.
7. **Proof on the real surface.** Every feature ships with simulator screenshots and tests of
   its pure logic.
8. **Every wake is a cold start.** The page can die whenever the phone locks. The session and
   the screen the operator was on live in the bridge's storage, and the app comes back to where
   they were. Daily use needs a privately installed packaged build, not a QR sideload.
9. **One HTTPS origin.** A packaged build can reach only the exact HTTPS origins listed when it
   is built. T3 and the ear are both served under the same tailnet name, the ear on a path.
10. **Every machine, one deck.** The app pairs with one T3 server, the home machine, where T-3PO,
   the digest and the notifier live. Every server the home T3 links to at full access joins the
   deck: the home machine's pocket service gets a one-time credential from it over T3's own link,
   and the app connects there itself, so the other machines run nothing of ours. The digest and
   the notifier on the home machine reach each machine the same way, read only, so a card gets
   the same service wherever its thread runs. Every card names its machine. Words go to the
   card's machine. A thread T3 moves to another machine keeps one card. A machine out of reach is
   asleep, not an error: its cards leave and the phone page says since when. T3's own forwarding
   was not enough: it relays one thread's stream, not the thread list, sending or approving
   (`docs/MACHINES.md`). T-3PO stays on the home machine and works on every one: it asks T3 for
   the machines each time, so its instructions name none, launches where the words point over
   T3's own link, and its Undo reaches any machine. A move is T3's own, from the card's menu,
   since no T3 tool lets an agent move another thread.
