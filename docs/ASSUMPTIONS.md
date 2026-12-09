# Assumptions

Nothing here has run on real G2 glasses. The operator does not have them yet. Every guess about
the hardware is a row in this table, so that a wrong guess costs a setting and not a redesign.

Rules for a row:

- The **default** is what the app does today. Prefer the pessimistic answer as the default path.
- The **fallback** already works. A feature that only works when the guess is right ships behind
  its row, off, or beside a path that does not need it.
- **Day one** is how the operator finds the truth in under a minute with the glasses on.
- Keep rows alphabetical by name. Add yours in the same PR as the code that depends on it.
- A guess code can act on is a **switch**: a field of `Hardware` in `src/surface/profile.ts`,
  set on the phone page's Hardware card or by the first-day check. Each surface's profile starts
  with its own answers. The Switches table below says which rows have one, and why the others need none.

| Assumption | Default we build on | If wrong | Fallback that already works | Day one check |
|---|---|---|---|---|
| A linked machine's address is in the build's network list | `app.json` lists bob and elitebook's tailnet origins, and the app redeems a machine's credential only at a listed address | The Even app blocks the machine's socket, so its cards never join the deck on the glasses; a machine at an unlisted address shows `Refused: not in this build's network list` | Pocket reaches any address; add the origin to `app.json` and `ALLOWED_ORIGINS`, repack | With bob linked to elitebook, open the phone page's Machines card in the Even app: `elitebook Connected` |
| A machine asleep leaves the deck within a minute | A machine whose socket drops is asleep 20 s later; a dead socket is found by the 20 s ping, so its cards leave within about 45 s and come back on its next shell | A sleeping laptop's tailnet address hangs a connect for minutes, so its cards stay, then come back late | The cards are the machine's last state; acting on one fails in the strip (`Send failed`) and changes nothing | Shut elitebook's lid with one of its cards on Now; watch the card leave and the phone read `Asleep since`; open the lid |
| Audio keeps coming while the display is awake | No on the G2 (switch `openMic` off): the mic opens only for a take | Frames stop or thin out after some seconds with the mic left open, so a wake phrase is missed | Hold or tap `Talk`, as today; pocket's own mic listens | The first-day check's Mic step holds the mic open a minute and counts the frames: 540 of 600 or more is yes |
| Bridge storage keeps 20 KB under one key | Quick reply's phrases, at most 100 sends and 20 KB, live under `t3ven.phrases.v1` | Phrases are lost at every cold start | Quick reply's default rows; phrases learned since the last start stay in memory | Send one Quick reply row to two threads, force-quit the Even app, reopen, read the phone page's Quick reply card |
| Countdown and corrected words land as one | With `Send without confirming` on, a correction repaints the body and the hint as two text updates, close enough to read as one | `Sends in 1` shows over the corrected words for one paint before `Sends in 2`. Then we move the countdown into the body's last line, so one text update carries both | The count restarts on every correction, so no words go out that showed less than two seconds | Turn on `Send without confirming`, say a thread name the ear corrects to a demo thread, watch the hint as the correction lands |
| Digest service is reachable from the app | The app streams digests from `<T3 origin>/digest` with a fetch body stream, and the gateway from loopback | No card ever shows a digest on the glasses | Every card keeps its reply's first lines, as journey `digest-down` shows; the digest address is a phone setting | Finish a demo thread and watch its card on Now for 10 s |
| Display sits just above the line of sight | Demo clips (`docs/DEMO.md`) draw the canvas 21.7 x 10.9 deg, its centre 7 deg above the camera's axis. The app does not depend on it | A demo clip shows the HUD too high, too low or the wrong size | `OPTICS` in `scripts/lib/demo.ts`; rerun `demo-overlay.ts composite` | With the glasses on, look at a door frame and note where the canvas's edges fall |
| Empty page is dark | Rest empties the strip and body, so nothing is lit | The glasses glow at rest | `Rest after: never`, and the operator takes them off or uses Even's own sleep | Let Now rest in a dim room and look |
| Even app mirrors phone notifications to the glasses | T-3PO for Android posts one notification per waiting card, outcome lines included, so the Even app can mirror it as a second alert route | The glasses get no alert from the phone app | Even Hub Notifications from the notifier; the phone still rings | Turn on T-3PO under Sources > Mobile apps in the Even app, finish a demo thread |
| Even app restart keeps the session | Session and screen live in the bridge's storage and are restored | The operator pairs again after every restart | Pairing takes one code on the phone page | Force-quit the Even app, reopen, open T3ven |
| Even app's notify poll carries the operator's login | The Even app on the phone polls `/even/notify` through Tailscale Serve, so the poll carries the operator's login and no web origin, and the notifier lets it take alerts. Nothing else may: a poll acknowledges and removes them | The poll comes from Even's cloud, from another login, or with a web origin. The notifier answers 401 and logs `even-poll-refused` with the reason, and the alerts wait. A refusal for the page's origin is remembered and shown on the phone page | Tap Allow it on pocket's Settings (`bob refused a page from <origin>. Allow it?`), which adds the origin to `tailnet.json` with no restart; ntfy on the phone, or T-3PO for Android | Finish a demo thread with Tailscale on: the card on the glasses within 60 s, and no `even-poll-refused` in `journalctl --user -u t3ven-notify` |
| Even app's page counts as the operator's own | The phone page in the Even app asks bob's pocket service for a session over the tailnet. The service lets a page use the operator's login only from bob's name, a local origin, an app scheme, or an origin in `~/.config/t3ven/tailnet.json`, so no website can | The page's origin is a web origin we do not know, or `null`; the service answers 401 and remembers the origin | Tap Allow it on pocket's Settings, which adds the origin to `tailnet.json` with no restart (never offered for `null`, which every sandboxed page shares); or the pairing form, with a code from `t3 pair` (GO-LIVE step 10). The first-day check's table names the refused origin | Open T3ven in the Even app with Tailscale on: `Connected over your tailnet`, or the form |
| Even's system does not dim or sleep the display | The app rests the display itself after `Rest after` | A system sleep hides peeks, or dims a screen the operator is reading | `Rest after: never` leaves it to the system | Set `Rest after: never`, leave Now 5 min |
| Font has only ASCII | HUD text folds to ASCII, glyphs are `? + x > !` | Nothing breaks. Accents and curly quotes stay unused | ASCII | The first-day check shows a line with accents next to its ASCII twin |
| Font widths match pretext | Asides sit at the right edge, the rule under the strip is a row of `_`, and the base card is centred with spaces, all by `@evenrealities/pretext` widths | Asides and `All clear` sit a few px off; the rule falls short or wraps | Left-aligned text and no rule read the same | Check the strip's aside against the rule's end on Now |
| Image tiles are slow | Text containers only. Canvas stays a lab, and the card's kind stays an ASCII glyph, not an image mark | We leave a nicer look unused | Text | Canvas bench, 10 s |
| Linked machines mint a session for the glasses | Each machine's T3 mints a one-time client credential over bob's full-access link (`peerLinks.pairClient`, `linkClientPairing`), as v0.1.15-nightly.20261206 does | An older T3 there, Linked environments off, or a link below full access: the phone reads `Refused` with what to do, and that machine's cards stay off the deck | T3 Code on that machine, as today | After step 16 of GO-LIVE, the phone page's Machines card reads `Connected` for each machine |
| List highlight survives a text update | A rebuild puts it on the first row; a text update leaves it. Pocket does the same | Pocket highlights a different row than the glasses after a notice | The simulator | On a card menu, scroll down two rows and wait for the strip to change, then look at the highlight |
| Listening while awake costs little battery | Unmeasured on glasses; the mic opens only while the display is awake, and rest closes it | The glasses or phone drain noticeably faster with `Listen for T-3PO` on | Turn the setting off on the phone page; hold to talk | Note the glasses' and phone's battery over an hour of ordinary use with the setting on, then off |
| Lit count at rest is cheap | `3 waiting` stays lit while resting | It costs battery or bothers the eye all day | `Count while resting` off on the phone | Wear it resting with cards for an hour |
| Long lists scroll to keep the highlight in view | Pocket shows the rows that fit and scrolls one row at a time past the bottom | Pocket pages a long list differently from the glasses | The simulator | Open Working with more than five threads, scroll to the end |
| Notifications arrive while locked | Even Hub polls our notifier every 60 s or less | Alerts come late or never | ntfy on the phone, or the Android companion | Lock the phone, finish a demo thread |
| One swipe sends one scroll event | A text menu moves its cursor one row per `textEvent` | The cursor skips rows on a long swipe, or lags | `rebuild` on: firmware lists move their own highlight | On a card menu, swipe once slowly and once long; count the rows the cursor moves |
| Page survives a phone lock | It does not. Every wake is a cold start | Nothing breaks. We restore more often than needed | Cold-start restore | Open a busy thread, lock 5 min, unlock |
| Plain hold reaches the app | Yes: a hold talks, and every talk also has a tap row | Hold opens the system menu and nothing reaches the app | `Talk` rows on every screen | The first-day check asks for a hold |
| Pocket text is as wide as on the glasses | Pocket and layout wrap with the pretext advance table, an upper bound. Simulator 0.9.5 draws lines 4 to 12% narrower (measured on screenshots) | Pocket breaks a line a word earlier than the glasses | Nothing to fix: layout never overflows either way | Put pocket and the glasses on the same card, compare line ends |
| Rebuild is slow and flickers | On the G2, `rebuild` off: menus paint as text, so opening, moving and closing one is a text update, and a rebuild that only data asked for waits 2 s (a tap never waits). A scripted ten minutes rebuilds once, not 61 times; a spoken message still rebuilds twice, since the voice page's hint is a container of its own. Pocket starts on: lists | A cursor move costs a text update (about 59 ms) where a list's highlight moves in the firmware for free | `rebuild` on paints firmware lists, which work today (`--menus list` in dev) | The first-day check times six rebuilds; then open a card menu and swipe through it fast |
| Release event can go missing | No: letting go ends a held take; a tap or 2 s of silence also do | The hint says `Let go` and the take ends on silence instead | Silence and tap end it | The first-day check waits 3 s for the release after the hold |
| Ring and temples send the same gestures | One grammar for both | Ring-only or temple-only gestures | Each `Msg` carries its source | Repeat tap, double, hold, scroll on each |
| Synthetic voices mishear a word as the operator's voice does | Only until a recording says otherwise. Five Piper voices guess which words need a slot and how each comes out; the operator's own recordings decide: a word heard right in their voice gives up its slot, a word heard wrong takes what their voice wrote as its alias, and the Words page says which is which | Words the voice gets wrong and no recording has heard yet get no slot, and their aliases do not match the ear | The correction pass fixes names from the session; real corrections and recordings outrank the probe; Pin and Add on the Words page; the recorder's "Your words" round turns the top guesses into facts in three minutes | Answered 2026-12-08: mostly wrong. The voice got 14 of 22 names-lexicon mentions right and the synthetic aliases matched 1 of its 8 misses; learning from the 40 recordings takes 8 of the deployed lexicon's 201 entries off their slot and replaces 5 entries' aliases (docs/EAR.md, Your own voice). Next: read one "Your words" round and look at the Words page |
| T3 Code's speech interface stays as read | The ear transcribes. With the voice setting's `speech` at `t3`, takes go to T3's `/ws/voice` and cleanup as v0.1.15-nightly speaks them (`src/t3/speech.ts`), an internal interface T3 may change without notice | Takes on `t3` fail with `The ear failed`, or partials or corrections stop | The ear, the default, which owns its protocol | Set `speech` to `t3` (the phone's Models row once it lands, `?speech=t3` in dev), hold on Now, say a sentence |
| Tailnet HTTPS origin is allowed in a packaged build | `https://bob.tail3b824a.ts.net` is whitelisted | The app cannot reach T3 from the Even app | Pocket surface in the phone browser | Pair on the phone page |
| Tailscale Serve vouches for the operator | A request through Serve carrying `Tailscale-User-Login` equal to bob's owner login needs no secret or code; Funnel never gets in (verified on bob, Tailscale 1.104.6: `docs/shots/tailnet/serve-check.md`) | The Pixel's requests arrive without the login, and pocket, the ear and the gateway answer 401 | The secrets and codes that worked before: the pairing form, the ear's secret, the `t3po://pair` link | Open `https://bob.tail3b824a.ts.net/t3ven/pocket.html` on the Pixel: the deck, with nothing typed |
| Text brightness steps show | No: every line at `textColor` 4 | The strip and hints do not look dim | Position alone tells the bands apart | The first-day check asks whether its dim lines look dimmer |
| Text update takes about 59 ms | No: tickers and live partials repaint once a second | Live text moves slower than it could | Once a second | The first-day check times eight text updates |
| The operator says the words they write | The lexicon's slots go to words with evidence: written in a message, added, pinned, a T3 word, corrected to, or got wrong in their voice. Project and repository names rank below those. A word that only a branch, a dependency or a machine names gets no slot. The recorder's "Your words" round reads only the words they wrote, added or pinned, then names, each in a sentence of their own where they wrote one | A word the operator says but never types, and that no project names, is misheard and never offered in a round. A sentence of theirs reads badly aloud | Add or Pin on the Words page. A real correction gives a word a slot. A benched word takes a slot once their voice gets it wrong. A word with no sentence of theirs gets a template | Answered in part 2026-12-09: on 70 recordings the benched words changed nothing on words with evidence (66 of 74 both ways, docs/EAR.md, Evidence). Next: read the next round, then dictate for a day and look at the Words page for a word the ear got wrong that is not listed |
| The mic can stay open while the display is awake | No on the G2 (switch `openMic` off): `audioControl(true)` is called only for a take. Pocket: yes | The firmware or the Even app closes the mic, refuses a second open, or caps how long it stays open | Hold or tap `Talk` opens a take, as today | The first-day check's Mic step; then say "Hey T-3PO" on Now with `Mic can stay open` on |
| Two rebuilds per spoken message go unnoticed | The voice page's hint is a container of its own, so the page rebuilds on the way in and out of it | Two flickers per spoken message. Then we give every page a hint container, empty where there is no hint, or lay the hint over the body (text containers may overlap in simulator 0.9.5), so the voice page is a text update | The flicker costs comfort, not function: every word still lands and a tap still sends | Hold on Now, say a sentence, let go, tap; watch for a flash on the way in and on the way out |

## Switches

The phone page's Hardware card holds one switch per guess the code can act on. The first-day
check (`src/hud/screens/check.ts`), started from that card, finds each answer and sets it.

- **Answers never gate input.** A hold that reaches the app always talks, and a release that
  arrives always ends a held take. `hold` and `release` say what the copy may promise.
- **Each surface starts with its own answers.** The G2 starts pessimistic where a wrong
  optimistic guess costs something (`glyphs`, `levels`, `openMic`, `rebuild`, `update`) and true for `hold`
  and `release`, whose absence costs nothing. Pocket starts all true: its answers are facts.
- **Each surface stores its own** under `t3ven.hardware.<glasses|pocket>.v1`: the glasses in the
  Even app's bridge storage, pocket in the browser's. A check on one never sets the other.
- Pocket's Settings has a separate Simulate group that makes pocket behave like the bad case at
  its edge (dropped holds or releases, late rebuilds and updates), to feel each fallback.

| Row | Switch | G2 starts | Off | On |
|---|---|---|---|---|
| Font has only ASCII | `glyphs` | off | Text folds to ASCII | Accents and curly quotes kept; byte caps count UTF-8 |
| Plain hold reaches the app | `hold` | on | Nothing offers a hold: the phone's Rest after row and pocket's pad point at the `Talk` rows. A hold that arrives still talks | A hold talks, and the phone and pocket say so. No glasses hint offers a hold either way |
| Rebuild is slow and flickers | `rebuild` | off | Menus paint as text; a data-driven rebuild waits 2 s and coalesces; a tap never waits | Menus are firmware lists; every data paint at 0.3 s |
| Release event can go missing | `release` | on | The hint says `Tap when done` | The hint says `Let go when done` |
| Text brightness steps show | `levels` | off | One level everywhere | Strip and hint at 2, body at 4 |
| Text update takes about 59 ms | `update` | off | Data paints once a second | Every 0.3 s |
| The mic can stay open while the display is awake, and Audio keeps coming | `openMic` | off | The mic opens only for a take; nothing listens for T-3PO's name | With `Listen for T-3PO` on, the awake display listens for the name and the strip shows `ear` |

The other rows need no switch:

- **Bridge storage, Even app restart, Page survives a phone lock**: the fallback is the only path
  (cold-start restore, phrases in memory), so an answer changes nothing in code.
- **Empty page is dark, Lit count at rest, Even's system dims**: already phone settings
  (`Rest after`, `Count while resting`).
- **Even app mirrors notifications, Notifications while locked, Tailnet HTTPS origin, Digest
  service is reachable, Tailscale Serve vouches, Even app's page counts as the operator's, A
  linked machine's address, Linked machines mint a session**: outside the app; the fallbacks are
  other services, first lines, or a secret or code, and the phone's Machines card says which.
- **A machine asleep leaves the deck within a minute**: a timing to read on the tailnet, not a
  device answer; the grace is a constant in `src/app/machines.ts`.
- **Font widths, Pocket width, List highlight, Long lists scroll, Ring and temples**: they decide
  where pocket and the glasses differ by a few pixels or a row, and nothing in the app branches on them.
- **Image tiles are slow**: the canvas lab measures it; the app uses no images.
- **Listening while awake costs little battery**: a phone setting already, `Listen for T-3PO while
  the display is awake`, which the operator turns off if it drains.
- **Synthetic voices mishear as the operator does**: not hardware; the Words page's Pin, Remove
  and Add are its switch, word by word, and real corrections and recordings outrank the probe by
  construction.
- **The operator says the words they write**: not hardware; the Words page's Add and Pin are its
  switch, word by word.
- **T3 Code's speech interface**: not hardware. The voice setting's `speech` is its switch, and
  it belongs on the phone page's Models section, not the Hardware card.
