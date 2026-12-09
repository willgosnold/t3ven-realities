# G2 gotchas from "Living With (and Building For) the Even Realities G2"

Source: Tommaso Nervegna, [Sorted Pixels](https://nervegna.substack.com/p/living-with-and-building-for-the), 2026-10-02, SDK 0.0.16 and CLI 0.1.14. Read in full on 2026-12-08. `curl` with a browser user agent returned the page. Its HTML body stops after about 700 words, and the full 5,834-word post sits in the page's `preloads-json`. We also read Even's [everything-evenhub](https://github.com/even-realities/everything-evenhub) plugin at `ff9d3b9`, which the article recommends, and the official docs at hub.evenrealities.com (networking, background lifecycle, contextual menu, page lifecycle, app submission, changelog).

Labels: **(A)** the author's claim, **(E)** Even's docs or plugin, **(V)** verified by us (with how), **(I)** our inference, **(O)** another app's code or notes, read by us, not seen on glasses by us.

## 1. The ones that change our plans

**1. With the phone locked, our app as built dies or reloads.** Article: "Reviewers test with the phone locked and the app in the background. The core flow has to work with glasses and ring alone." (A) Even's docs say a QR sideload "dies when the WebView backgrounds". On iOS they say "Do not assume JavaScript, timers, or connections keep running after background or lock", and on Android "Reconstruct in-memory state after a cold start." (E)
- Hits: VISION's thesis ("when you are not at the keyboard"), the `canvas.md` hardware test (QR only), and `src/main.ts`, which keeps all state in memory and reconnects only on socket close.
- Do instead: run day to day from a private `.ehpk` build, never a QR sideload. Treat every resume as a cold start. Keep pairing and the current screen in `bridge.setLocalStorage`, check the socket and reopen the mic on resume, and make "lock the phone for 5 minutes" a release check. (I)

**2. Hold-to-talk may be the system menu's gesture.** The article lists "Tap, double tap, swipe up, swipe down, long press." (A) Even's plugin calls the gesture behind events 9 and 10 "tap then long press" and says "The OS uses tap then long press for its own contextual menu. Whether the gesture reaches your app depends on which layer owns the press, so treat it as an enhancement rather than the only path to a feature." It also says "The pair is not guaranteed", meaning the release can be lost. (E)
- Hits: VISION's grammar table (Hold is Talk) and its line "Tap-then-hold belongs to the system menu, so nothing uses it". The two may be one gesture. Also SPECS Voice, Now ("Hold: talk to T-3PO") and Decision.
- The SDK typings call event 9 "a sustained press" (V, `index.d.ts:880`). The simulator sends `long_press` and `context_menu` as separate actions, so it cannot tell. Even's own Terminal Mode reportedly does "Tap the R1 ring to approve, hold for voice input" ([smartwearables.io](https://www.smartwearables.io/blog/even-realities-g2-terminal-mode-what-changed-2026), secondhand).
- Do instead: settle this on the glasses before building Voice (test 1 in section 5). Give voice a tap path too, such as a `Speak` row in Actions with tap to stop. End a recording on `FOREGROUND_EXIT` (5) or after a hard cap, never only on release. (I)

**3. A packaged build reaches only fixed HTTPS origins.** Article: "Network access needs a whitelist of domains". (A) Docs: "Use the full origin (`https://api.example.com`) - bare hostnames and wildcards aren't supported", "Anything not in the whitelist is blocked", and "Plain `http://` is only useful for local dev against a LAN dev server." (E)
- Hits: VISION decision 4 (pair at runtime with any server), `app.json` (only `http://127.0.0.1:3773`), and the local ear, which is a second origin.
- Do instead: serve T3 and the ear over HTTPS on the operator's tailnet names (for example `tailscale serve`) and pack those exact origins. Pairing at runtime then supplies the token, not the origin. (I) The author reaches his own agent "over a Tailscale tunnel" from the glasses app but does not say whether over http or https. (A)

**4. Our build ships the T3 bearer token.** Article: "An API key inside an installable WebView app is readable by anyone curious enough to look." (A) Docs: "Don't put secrets or API keys in the `.ehpk`." (E)
- Hits: `src/main.ts` reads `VITE_T3_TOKEN`. (V) `bun run build` with `.env.local` puts the token in `dist/index-*.js` (grep for the token value, never printed).
- Do instead: never `evenhub pack` today's `dist`. Land runtime pairing before the first packaged build, and keep the session in `bridge.setLocalStorage`. Docs: "Browser `localStorage` belongs to the WebView origin", and the plugin says it does not reliably persist. (E)

**5. A packaged mic needs a permission we have not declared.** Article: "the microphone needs its own permission." (A) It is named `g2-microphone`, and review flags permissions the code never uses. (E) Add it to `app.json` in the same PR that calls `audioControl`.

**6. One stuck bridge call freezes the HUD for good.** The article's real bugs were "a missing .catch() that left a counter stuck forever, and request slots that never freed." (A) The plugin says "a single flaky hop can hang ~30s; wrap calls in `Promise.race` with a few-second cap" and "concurrent render + storage calls can crash the connection." (E)
- Hits: `src/main.ts` chains every paint on one `queue` promise with no timeout. `src/hud/model.ts:16,281` caps thread text at `MAX_TEXT_CHARS = 1000`, and the head, body and footer fill exactly 1,000. `canvas.md` measured that a rebuild at 1,000 never settles. (I, from reading the code, not reproduced) A long reply can therefore hang the queue forever.
- Do instead: cap at 999 bytes, time out every bridge call, and put storage and `audioControl` on the same queue.

**7. Moving text on the list screen costs a flicker.** Article: "Moving text is visual noise. Put it at the top and it drags your gaze every second". Also "Ten lines... Every line you spend on your app's name, a timer or a counter is a line you took away". (A) A list cannot be updated in place, and a rebuild has a "brief flicker on hardware". (E)
- Hits: SPECS Now rows show "elapsed time for a working thread", so every minute is a list rebuild. The thread page spends a line on the `[2x: back]` footer (`model.ts:270`).
- Do instead: drop ticking times from Now rows and rebuild Now only when a status changes. Keep elapsed time on the Thread strip, which is a text upgrade. Show footer hints only where a gesture is not obvious, such as approvals. (I)

**8. Speech-to-text will mangle our nouns.** Article: "Deepgram turns 'Esselunga' into 'esse lunga'", so he tells the model "to reconstruct the most likely name... Read the verdict, not the transcript." (A)
- Hits: SPECS Voice and T-3PO relay ("Tell the billing thread to skip the migration"). Project names, file paths and identifiers are exactly these nouns.
- Do instead: pass live project and thread titles to the ear as a vocabulary hint. Tell T-3PO to match names loosely and to name the thread it picked in its `HUD:` reply. (I)

## 2. The ones that confirm what we chose

- Text containers with `textContainerUpgrade` are the fast path, and a rebuild flickers. (A, E)
- On a text page a tap is a `sysEvent` with no `eventType`, and swipes are `textEvent` 1 and 2. (V) We saw this in the simulator, and `toInput` in `main.ts` already handles it.
- The mic opens only after the startup page exists ("The other way round quietly fails"). (A, E) AGENTS.md already says so.
- Double tap leaves the app on home through `shutDownPageContainer(1)`, which is what review requires on the root page. Back on inner pages is allowed. (E)
- Outcome first, `HUD:` in four lines: "Ten lines is the whole document." (A)
- The Now screen shows state, not process: "surface the state change, hide the process". (A) The Thread ticker is opt-in, and newest-last puts motion at the bottom "like subtitles". (A)
- Push-to-talk, not always listening, avoids the consent and GDPR problem the author raises about always-on microphones. (A)
- An ASCII-only HUD is safe. The firmware silently skips glyphs it lacks. (A, E)
- Words over symbols ("FALSO lands instantly, while a cross asks you to remember") supports spelled-out strips such as `steer ->` and `All clear`. Keep row glyphs, because they are fixed and few. (A, I)

## 3. Facts worth adding to AGENTS.md

- Phone lock (Even docs, not verified by us): a QR sideload dies when the WebView backgrounds. On iOS, JS, timers and sockets may stop. On Android the page may cold start. Use a private `.ehpk` for anything that must survive a lock, and persist with `bridge.setLocalStorage`, not browser `localStorage`.
- Network whitelist (Even docs, not verified by us): one exact origin per entry, HTTPS, no wildcards or bare hosts, and a repack to change it. It is not a CORS bypass. Plain http is meant only for LAN dev.
- Permissions (Even docs, not verified by us): `g2-microphone` for the glasses mic and `phone-microphone` for the phone mic. Review flags unused permissions.
- Long press (verified in simulator 0.9.5): events 9 and 10 arrive as `sysEvent` on both list and text pages. The `context_menu` action sends `sysEvent` 4 on open and 5 on close. Even calls the gesture "tap then long press", the one that raises the OS menu. Whether a plain hold reaches the app is unverified on hardware, and the release can go missing.
- Bridge calls (Even plugin, not verified by us): one flaky BLE hop can hang a call for about 30 s. Serialize every call, storage included, and time each one out after a few seconds.
- Text brightness: `textColor` 0..4 on text containers (verified in typings). Adjacent levels barely differ on glasses (Even docs). Omitting it on upgrade keeps the current level.
- Contextual menu (verified in typings): `menuObject` takes up to 10 items with labels of 32 bytes or less. A rebuild without it clears the menu. Menu clicks bypass `isEventCapture`.
- Text page swipes (verified in simulator 0.9.5): `textEvent` 1 and 2 arrive even when the text fits, so the app can page its own text without overflowing the container.
- Mic toggles (verified in simulator 0.9.5, `labs/mic-toggle.html`): an `audioControl(true)` within about 100 ms of an `audioControl(false)` returning leaves the old capture running beside the new one, and both feed the app, so the audio comes out interleaved. Leave `MIC_SETTLE_MS` between them; the Even surface does. Unverified on hardware.
- Audio (verified in typings): `audioEvent.speakerRole` is `self`, `other` or `unknown`. It is an app-side guess and reads `unknown` on the phone mic.
- The firmware font silently skips glyphs it lacks (author's hardware experience, not verified by us). Measuring with `@evenrealities/pretext` shows missing glyphs at about 4 px against 20 for real ones.

## 4. Things the article is unsure of or that look wrong

- "Long press" (article) against "tap then long press" (Even plugin, docs, changelog) against "a sustained press" (`index.d.ts:880`). We checked all three. They disagree, and only the glasses can settle it.
- "Double tap must always exit. It's a store review rule." This overstates it. The submission guide requires only that a double tap on the root page call `shutDownPageContainer(1)`, and its Chess example opens an in-app menu instead.
- The text cap: the plugin says 1,000 characters on create and rebuild. Our `canvas.md` measured 999 in simulator 0.9.5, with the call never settling at 1,000. Trust 999 bytes.
- The plugin's `background-state` skill documents `setBackgroundState`, `onBackgroundRestore` and a "headless WebView migration". SDK 0.0.16, the newest on npm, exports neither function (0 hits in `index.d.ts` and `dist/*.js`). The official background page and changelog never mention them. Treat them as unreleased.
- Docs and simulator agree that opening the context menu sends `FOREGROUND_ENTER` (4) and closing it sends `FOREGROUND_EXIT` (5). (V) So 5 does not always mean the phone went to the background.
- The pretext "4 px means missing glyph" test is the author's own trick, and the library warns about it. We did not run it, because pretext is not installed here.
- What the font holds (read from `@evenrealities/pretext` 0.1.4's tables on 2026-12-09, as data, not on hardware). Four fonts in a fallback chain: `evenroster` (415 glyphs: ASCII but for `$` and the backtick, Latin-1 and Latin Extended-A letters, curly quotes, both dashes, `…`, `•`, `·`, `«»`, `‹›`), `evenroster_crylgrek` (299: Cyrillic, Greek, `$` and the arrows `←↑→↓`), `cn` (CJK, plus about 340 symbols at 20 px: `●○◎◐`, `■□▲▼▶◀◆`, `★☆`, `♪♬`, `☎`, box drawing, block elements `▁▂▃▄▅▆▇█`, circled digits `①` to `⑮`, `⇒⇔`) and `evenemoji` (102: faces, hearts, hands, `👀`, `🔥`, `✅`, `🎶`). No microphone, no ear, no speaker, no `✓` or `✗`. The backtick has no glyph in any of the four.
- "Node 20, or 22 and later" (article) against "Node 22.13+ or 24+" (Even quickstart). We use bun, so this does not affect us.

## 5. What only the operator's real glasses can settle

1. Plain hold, and tap then hold, on the temple and on the ring, on a list page and a text page. Does the app get 9 and 10, or does the OS menu open?
2. Private build, phone locked for 5 minutes: does the socket survive, does the ticker keep updating, and does the page reload? A reload shows up as a non-zero `createStartUpPageContainer` result.
3. Hold to talk with the phone locked: do audio frames arrive, and does the release event land?
4. A packaged build against `https://<host>.ts.net` and against `http://100.x.y.z:3773`: which origins load, and how must `wss://` be written in the whitelist?
5. How visible is the rebuild flicker on the Now list, and does `textContainerUpgrade` keep the firmware's scroll position on a long page?
6. Is `textColor` 2 against 4 legible outdoors?

## 6. What other apps guard against

Read on 2026-12-09 with `gh api repos/<repo>/contents/<path>`. Each is another app's code or
notes **(O)**: they had glasses and we do not, but none of them measured more than it needed.
We wrote our own guard (`src/surface/settle.ts`, windows in `SETTLE` in `src/surface/profile.ts`)
and copied no code; Pane and GlanceCode are MIT.

1. **One long swipe can send several scroll events.** `greenfield-inc/Pane` `glasses/src/input.ts`:
   "A long swipe can arrive as several scroll events; they count as one until the ring is quiet
   this long", 300 ms. `steventsvik/Tellurion` `macos/PhoneWeb/glasses/input.js`: "one swipe can
   be reported more than once", 300 ms. `sousyllc/glancecode` `app/src/input.ts`: "the debouncing
   real hardware needs (duplicate events, phantom scrolls after text updates)", 220 ms per
   direction. `nickustinov/even-g2-notes` `docs/input-events.md`: "Scroll events can fire
   rapidly. Use a cooldown (e.g. 300ms)"; `nickustinov/snake-even-g2` `g2/events.ts` uses 200 ms.
   Every one treats the extras as noise. None says whether a longer swipe sends more, which is
   what a long swipe moving further needs. The first-day check's swipe step measures it.
2. **A page write can make the firmware send a scroll.** Pane and GlanceCode drop a scroll within
   120 ms of their own last display write. Our text menus write on every cursor move, so such a
   scroll would move the cursor again.
3. **The release of a hold can also arrive as a click.** Pane drops a click within 500 ms of a
   release.
4. **A tap that lingers can arrive as a click and a hold.** `voglster/lumbergh` `glasses/lens.js`
   gives a gesture 400 ms to itself: "Without it, tapping to send also opened the microphone."
   Not guarded here (docs/ASSUMPTIONS.md).
5. **A swipe in a run of them can arrive as a tap.** `jarekbird/g2-tap-guard` `README.md`: steady
   scrolling sends events about 0.7 to 0.9 s apart, stray taps land on that rhythm, and a 1.5 s
   window caught them. Not guarded here: it would delay every swipe-then-tap. The swipe step
   counts such taps.
6. **Which way is down is disputed.** Even's `even-realities/everything-evenhub`
   `plugins/everything-evenhub/skills/handle-input/SKILL.md`: swipe up is `SCROLL_TOP_EVENT` (1),
   swipe down `SCROLL_BOTTOM_EVENT` (2) **(E)**. `wmoto-ai/cc-g2` `docs/known-limitations.md`: on
   glasses event 1 fires on a physical down swipe, and firmware lists move their highlight the
   other way from the simulator. `nickustinov/pong-even-g2` `README.md`: "Swipe directions are
   inverted". The `swipeNext` switch turns the app's own swipes round; a firmware list moves its
   own highlight and nothing turns it.
7. **A capture text container that overflows eats swipes.** cc-g2 tried a text menu with a cursor
   on glasses in February 2026 and rolled it back: the firmware scrolls an overflowing text
   container and reports only its boundaries. `hashgraph-online/awesome-codex-plugins`
   `plugins/hinty-eu/smart-glasses-skills/skills/smart-glasses/references/input.md`: "keep the
   capture container from overflowing so swipes arrive". pong keeps a hidden one-space text
   container with `isEventCapture: 1` on every page. Ours: the body or the list captures, every
   body is cut to its lines, and `src/hud/fits.test.ts` checks every screen in the sheet **(V,
   by layout, not on glasses)**. Simulator 0.9.5 scrolls the same way (AGENTS.md, From the field,
   Text page swipes).
