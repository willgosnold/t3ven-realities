# Maps

Interactive maps of the whole project, drawn with [Archify](https://github.com/tt-a1i/archify)
3.3.5 (tag `v3.3.5`, commit `9045d28304f325409b5170198633bb653fc203b9`). Each box cites its
source lines at commit `a8d3961`, and Archify checks every citation against that commit. The
diagnosis review reads the analysis at `8c2b820`, the commit it reviewed.

**The built pages are not in git.** They are about 12 MB and rebuild in under a minute, so this
folder holds their sources, `build.sh` and nothing generated. Read them on the tailnet at
`https://bob.tail3b824a.ts.net/apk/map/`, or build them here and open `maps.html`. Screenshots of
each are in `docs/shots/map/`.
Tailscale Serve's file server redirects any URL ending in `index.html` to the parent folder, so
the hub is `maps.html`, and `index.html` is a copy of it that the folder URL serves.

| Page | Shows | Source |
|---|---|---|
| `maps.html`, `index.html` | What the project is, what is in flight, and a link to each map | `src/maps.architecture.json` |
| `system.html` | The three surfaces, the kernel, T3 Code and the five services on bob, with what each arrow carries | `src/system.architecture.json` |
| `voice.html` | A spoken message from hold to the card on Now | `src/voice.sequence.json` |
| `kernel.html` | `update`, `view`, effects, drivers, the cursor rule and where the six hardware answers act | `src/kernel.architecture.json` |
| `screens.html` | The screens and how navigation moves between them | `src/screens.lifecycle.json` |
| `bob.html` | Units, ports, Tailscale paths, T3 sessions, files and what a redeploy restarts | `src/bob.architecture.json` |
| `models.html` | Every model call: what it reads, what it may do, its default, where to change it | `src/models.architecture.json` |
| `unproven.html` | Every row of `docs/ASSUMPTIONS.md` and ANDROID.md's guesses, at the part they could break | `src/unproven.py` writes `src/unproven.architecture.json` |
| `diagnosis.html` | Archify's Code Analysis of the TypeScript, as it gives it | `archify code-analysis prepare` |
| `diagnosis-review.html` | Which of those findings hold up against the code | `src/diagnosis-review.archify.md` |
| `phone.html` | The same facts as tables, for a phone | `src/phone.archify.md` |

Diagram pages open dark through the hub's `?theme=dark` links and keep the reader's toggle.
The two one-page explainers follow the device's theme and have their own switch.

## Rebuild

Install Archify for your user from the tag, not with `npx skills@latest`:

	git clone --depth 1 --branch v3.3.5 https://github.com/tt-a1i/archify /tmp/archify
	cp -r /tmp/archify/archify ~/.claude/skills/archify

Edit a source in `src/`, then rebuild that map, or all of them. When the code a map cites has
moved on, commit the code first, then move every citation to that commit:

	python3 docs/map/src/repin.py HEAD

It follows each cited range through the diff and through renames, and names any citation whose
lines are gone, for a person to cite again. Then rebuild:

	docs/map/build.sh bob
	docs/map/build.sh

The script turns off Archify's update check, which fetches a version manifest from archify.si.
Nothing else in the build reaches the network. Archify's browser check needs a Chromium. Unless
`ARCHIFY_CHROME` names one, the build uses Playwright's through `scripts/lib/archify-chrome.sh`,
which runs it with `--no-sandbox` as bob needs. Then
copy the pages to the tailnet:

	mkdir -p ~/.local/share/t3ven/apk/map && cp docs/map/*.html ~/.local/share/t3ven/apk/map/

A change to the architecture changes the source of the map that shows it, in the same pull
request, and the build must still pass. The built pages go to the tailnet at deploy, with the
copy above. A new row
in `docs/ASSUMPTIONS.md` needs a line in `src/unproven.py`. The script stops until the row has
one.

## Limits

- Archify draws at desktop size. At 412 px a diagram shrinks to fit or pans, so `phone.html`
  carries the same facts as tables.
- `screens.html` leaves out the hold and double-tap arrows and the Approve screen, and names
  them in a card. Archify could not lay out all 21 moves readably.
- The diagnosis covers the 192 TypeScript files only, not the Python or the Kotlin.
