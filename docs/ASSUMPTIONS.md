# Assumptions

Nothing here has run on real G2 glasses. The operator does not have them yet. Every guess about
the hardware is a row in this table, so that a wrong guess costs a setting and not a redesign.

Rules for a row:

- The **default** is what the app does today. Prefer the pessimistic answer as the default path.
- The **fallback** already works. A feature that only works when the guess is right ships behind
  its row, off, or beside a path that does not need it.
- **Day one** is how the operator finds the truth in under a minute with the glasses on.
- Keep rows alphabetical by name. Add yours in the same PR as the code that depends on it.

| Assumption | Default we build on | If wrong | Fallback that already works | Day one check |
|---|---|---|---|---|
| Bridge storage keeps 20 KB under one key | Quick reply's phrases, at most 100 sends and 20 KB, live under `t3ven.phrases.v1` | Phrases are lost at every cold start | Quick reply's default rows; phrases learned since the last start stay in memory | Send one Quick reply row to two threads, force-quit the Even app, reopen, read the phone page's Quick reply card |
| Empty page is dark | Rest empties the strip and body, so nothing is lit | The glasses glow at rest | `Rest after: never`, and the operator takes them off or uses Even's own sleep | Let Now rest in a dim room and look |
| Even app mirrors phone notifications to the glasses | T-3PO for Android posts one notification per waiting card, outcome lines included, so the Even app can mirror it as a second alert route | The glasses get no alert from the phone app | Even Hub Notifications from the notifier; the phone still rings | Turn on T-3PO under Sources > Mobile apps in the Even app, finish a demo thread |
| Even app restart keeps the session | Session and screen live in the bridge's storage and are restored | The operator pairs again after every restart | Pairing takes one code on the phone page | Force-quit the Even app, reopen, open T3ven |
| Even's system does not dim or sleep the display | The app rests the display itself after `Rest after` | A system sleep hides peeks, or dims a screen the operator is reading | `Rest after: never` leaves it to the system | Set `Rest after: never`, leave Now 5 min |
| Font has only ASCII | HUD text is ASCII, glyphs are `? + x > !` | Nothing breaks. Richer glyphs stay unused | ASCII | A glyph test card shows candidates next to ASCII |
| Font widths match pretext | Asides sit at the right edge, the rule under the strip is a row of `_`, and the base card is centred with spaces, all by `@evenrealities/pretext` widths | Asides and `All clear` sit a few px off; the rule falls short or wraps | Left-aligned text and no rule read the same | Check the strip's aside against the rule's end on Now |
| Image tiles are slow | Text containers only. Canvas stays a lab, and the card's kind stays an ASCII glyph, not an image mark | We leave a nicer look unused | Text | Canvas bench, 10 s |
| List highlight survives a text update | A rebuild puts it on the first row; a text update leaves it. Pocket does the same | Pocket highlights a different row than the glasses after a notice | The simulator | On a card menu, scroll down two rows and wait for the strip to change, then look at the highlight |
| Lit count at rest is cheap | `3 waiting` stays lit while resting | It costs battery or bothers the eye all day | `Count while resting` off on the phone | Wear it resting with cards for an hour |
| Long lists scroll to keep the highlight in view | Pocket shows the rows that fit and scrolls one row at a time past the bottom | Pocket pages a long list differently from the glasses | The simulator | Open Working with more than five threads, scroll to the end |
| Notifications arrive while locked | Even Hub polls our notifier every 60 s or less | Alerts come late or never | ntfy on the phone, or the Android companion | Lock the phone, finish a demo thread |
| Page survives a phone lock | It does not. Every wake is a cold start | Nothing breaks. We restore more often than needed | Cold-start restore | Open a busy thread, lock 5 min, unlock |
| Plain hold reaches the app | Unknown. Hold talks, and every talk also has a tap row | Hold opens the system menu | `Talk` rows on every screen | Hold the ring 1 s on Now |
| Pocket text is as wide as on the glasses | Pocket and layout wrap with the pretext advance table, an upper bound. Simulator 0.9.5 draws lines 4 to 12% narrower (measured on screenshots) | Pocket breaks a line a word earlier than the glasses | Nothing to fix: layout never overflows either way | Put pocket and the glasses on the same card, compare line ends |
| Rebuild is slow and flickers | `hardware.rebuild` false, so menus paint as text: opening, moving and closing one is a text update. A scripted ten minutes rebuilds once, not 61 times | A cursor move costs a text update (about 59 ms) where a list's highlight moves in the firmware for free | `hardware.rebuild` true paints firmware lists, which work today (`--menus list` in dev) | Open a card menu and swipe through it fast, flip the switch, do it again; keep the quicker one |
| One swipe sends one scroll event | A text menu moves its cursor one row per `textEvent` | The cursor skips rows on a long swipe, or lags | `hardware.rebuild` true: firmware lists move their own highlight | On a card menu, swipe once slowly and once long; count the rows the cursor moves |
| Release event can go missing | Recording ends on release, tap, or 2 s of silence | Nothing breaks | Silence and tap end it | Hold, speak, let go |
| Ring and temples send the same gestures | One grammar for both | Ring-only or temple-only gestures | Each `Msg` carries its source | Repeat tap, double, hold, scroll on each |
| Tailnet HTTPS origin is allowed in a packaged build | `https://bob.tail3b824a.ts.net` is whitelisted | The app cannot reach T3 from the Even app | Pocket surface in the phone browser | Pair on the phone page |
| Text brightness steps show | Strip and hint at `textColor` 2, the body at 4 | Dim text washes out, or looks as bright as the body | `LOOK.meta` to 3 or 4 in `src/hud/page.ts`; position alone tells the bands apart | Read Now's strip outdoors |
| Text update takes about 59 ms | Tickers and live partials update in place | Live text stutters | Slower update rate, a setting | Watch a busy thread's ticker |
