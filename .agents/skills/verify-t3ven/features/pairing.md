# Pairing and the phone page

With no session the glasses say to open the phone, and the phone page shows a pairing form. A
code from `t3 pair` trades for a 30-day session, the glasses connect, and the phone page becomes
the app's settings: server, count of threads that need the operator, ear, send without confirming,
rest, Reset T-3PO, Quick reply phrases, Forget.

## Sub-features

- `pair-unpaired`: glasses `Open T3ven on your phone`; phone `Pair with your T3 server`.
- `pair-refused`: a wrong code says `That code didn't work` with `Try again`.
- `pair-ok`: the right code pairs; the phone shows the server and `N threads need you`.
- `pair-deck`: the glasses show Now once paired.
- `phone-settings`: Ear, Send without confirming, Rest after, Count while resting, Reset T-3PO.

## How to get to it (user POV)

- Open the app with no session (a fresh install, or after Forget). The phone page is the app's
  page inside the Even app.

## Driving it with verify.ts

Run `bun scripts/verify.ts run pairing`.

Preconditions:

- Fake scenario `finished`, app opened with `?dev=0` so the `.env.local` session stays out.
- The fake takes the one code `FAKE-PAIR` and refuses any other.

- **Unpaired.** The glasses read `Open T3ven on your phone`; the phone reads `Pair with your T3 server`.
- **Wrong code.** Fill `Server address` with the fake's origin and `Pairing code` with `WRONG-CODE`, tap `Pair`. The server logs `pair refused`; the phone reads `That code didn't work`.
- **Try again.** Tap `Try again`. The form returns.
- **Pair.** Fill the fields again with `FAKE-PAIR`, tap `Pair`. The server logs `pair accepted`; the phone shows `fake T3`, `2 threads need you`, and Settings.
- **Deck.** The glasses show `1/2  done` and `api: fix the oauth ...`.
- **Proof.** Shots `01-glasses-unpaired` to `05-glasses-paired-deck`; the phone shots show the form, the refusal and the paired page.

## Gotchas

- Without `?dev=0` the `.env.local` dev session (or the fake's, under `--fake`) is used and the
  form never shows.
- The phone page shot shows the server's host; never shoot it on the real server with a token in a field.
- `Forget` and `Reset T-3PO` ask for a second tap within 4 s. Neither is in this journey.
- Pairing on a real G2 against the tailnet origin is unverified (`docs/ASSUMPTIONS.md`).
