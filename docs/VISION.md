# Vision

t3ven-realities is the fastest way to stay in the loop with T3 Code agents when you are not at
the keyboard. It runs on Even Realities G2 glasses with the R1 ring.

## Thesis: attention, not chat

The desk is for reading and writing. The glasses are for the moments in between. The machine
taps you when it needs you, and you answer with one gesture or one sentence. This is not a small
chat client. Every screen answers one of three questions:

1. **What needs me?** Glance. The answer is the first thing on screen.
2. **What do I decide?** Approve, deny, answer or steer in two gestures or fewer.
3. **What do I want next?** Hold and speak. New work starts.

A feature that serves none of the three does not ship.

## Interaction grammar

One gesture has one meaning on every screen. Temple and ring send the same gestures.

| Gesture | Meaning |
|---|---|
| Tap | Yes. Go deeper, or do the highlighted thing. |
| Double tap | No. Back, cancel. On the home screen it exits. |
| Scroll | Move the selection or the page. |
| Hold | Talk. Release ends it. The screen decides where the words go. |

Hold routes by context: on a thread it messages that thread, on a question it answers it, on
home it goes to Jarvis, the concierge thread that starts new work. Tap-then-hold belongs to the
system menu, so nothing uses it. Head gestures (nod yes, shake no) are a lab experiment.

Status glyphs are ASCII and fixed: `!` needs approval, `?` asks a question, `>` working,
`x` failed, two spaces for idle.

## Taste rules

- Lead with the outcome. Never open on a wall of text.
- Two gestures from wake to resolving the most urgent item.
- Input gets visible feedback at once. Never wait on the network to acknowledge a tap.
- Nothing destructive without a visible confirm. Reads never ask.
- No settings on the glasses. Settings live on the phone page of the app.
- After you resolve something, the HUD moves you to the next thing that needs you, or says
  "All clear".
- Ship less, ship better. A rough feature is cut, not merged.

## Screens

- **Now** (home). Attention-sorted threads and a one-line status strip.
- **Thread**. Live ticker of what the agent is doing, then its latest reply, outcome first.
- **Decision**. An approval with the real command or diff, or a question with its choices.
- **Reader**. A long reply, paged.
- **Actions**. Interrupt, quick replies, read, settle.
- **Voice**. Listening, then the transcript, then confirm.
- **Launch**. Speak a task, pick a project, go.

## Architecture decisions

1. **One loop.** State, messages, `update(state, msg)` returning new state and effects, and
   `view(state)` returning a page. All pure. Screens are modules in a registry and navigation is
   a stack. Effects run in drivers at the edge. See `docs/ARCHITECTURE.md` once the kernel lands.
2. **T3 is the backend.** The app speaks T3's own client protocol. No relay server for core
   features.
3. **Voice needs an ear.** T3 has no speech-to-text. The ear is a pluggable transcriber. The
   first one is a small local service next to the T3 server, private and free to run.
4. **Pairing at runtime.** No token baked into builds. The phone page pairs with a T3 server and
   stores the session.
5. **Agents write for the HUD.** Messages sent from the glasses ask for a short `HUD:` summary,
   and the thread screen shows it first.
6. **Labs.** Risky ideas live in `src/labs/`, off by default, and merge only with evidence.
   Current labs: a full-bitmap canvas renderer, and head gestures from the IMU.
7. **Proof on the real surface.** Every feature ships with simulator screenshots and tests of
   its pure logic.
