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
| Even app mirrors phone notifications to the glasses | T-3PO for Android posts one notification per waiting card, outcome lines included, so the Even app can mirror it as a second alert route | The glasses get no alert from the phone app | Even Hub Notifications from the notifier; the phone still rings | Turn on T-3PO under Sources > Mobile apps in the Even app, finish a demo thread |
| Even app restart keeps the session | Session and screen live in the bridge's storage and are restored | The operator pairs again after every restart | Pairing takes one code on the phone page | Force-quit the Even app, reopen, open T3ven |
| Font has only ASCII | HUD text is ASCII, glyphs are `? + x > !` | Nothing breaks. Richer glyphs stay unused | ASCII | A glyph test card shows candidates next to ASCII |
| Image tiles are slow | Text containers only. Canvas stays a lab | We leave a nicer look unused | Text | Canvas bench, 10 s |
| Notifications arrive while locked | Even Hub polls our notifier every 60 s or less | Alerts come late or never | ntfy on the phone, or the Android companion | Lock the phone, finish a demo thread |
| Page survives a phone lock | It does not. Every wake is a cold start | Nothing breaks. We restore more often than needed | Cold-start restore | Open a busy thread, lock 5 min, unlock |
| Plain hold reaches the app | Unknown. Hold talks, and every talk also has a tap row | Hold opens the system menu | `Talk` rows on every screen | Hold the ring 1 s on Now |
| Rebuild is slow and flickers | Menus are rebuilds, about 22 in ten minutes. Card moves are text updates | Menus feel heavy | Text-page menus (not built) | Tap a card, judge by eye |
| Release event can go missing | Recording ends on release, tap, or 2 s of silence | Nothing breaks | Silence and tap end it | Hold, speak, let go |
| Ring and temples send the same gestures | One grammar for both | Ring-only or temple-only gestures | Each `Msg` carries its source | Repeat tap, double, hold, scroll on each |
| Tailnet HTTPS origin is allowed in a packaged build | `https://bob.tail3b824a.ts.net` is whitelisted | The app cannot reach T3 from the Even app | Pocket surface in the phone browser | Pair on the phone page |
| Text update takes about 59 ms | Tickers and live partials update in place | Live text stutters | Slower update rate, a setting | Watch a busy thread's ticker |
