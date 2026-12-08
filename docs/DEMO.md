# A demo clip

A five-second clip of the app in use: the real glasses display, filmed from the simulator, laid
over a first-person video as the lens would show it. One command, from any clip:

    bun scripts/demo-overlay.ts <clip> --publish

It films the app (`bun scripts/verify.ts run demo`, about a minute), then composites, then copies
the clip and a poster frame to `~/.local/share/t3ven/apk/demo/`, which bob serves on the tailnet
only at `https://bob.tail3b824a.ts.net/apk/demo/t3ven-demo.mp4`. Everything else stays in
`~/.local/share/t3ven/demo/`, mode 600. A clip of a room is private: it, and every frame made
from it, never goes in git, PR text or PR images.

    bun scripts/demo-overlay.ts capture                       # film only
    bun scripts/demo-overlay.ts composite <clip>              # again on the last film
    bun scripts/demo-overlay.ts composite <clip> --no-captions --out ~/.local/share/t3ven/demo/clean.mp4

The output keeps the clip's size, length and sound (copied, not re-encoded), in H.264 and AAC so
a phone plays it inline. The clip may be any length the film covers: the story needs 5 s.

## ffmpeg

From `$FFMPEG`, else PATH, with libx264. Without root:

    mkdir -p ~/.local/share/t3ven/tools/ffmpeg && cd ~/.local/share/t3ven/tools/ffmpeg
    bun add --ignore-scripts ffmpeg-static && node node_modules/ffmpeg-static/install.js
    export FFMPEG=~/.local/share/t3ven/tools/ffmpeg/node_modules/ffmpeg-static/ffmpeg

It is not a dependency of the repo.

## The story

The journey `demo` (`.agents/skills/verify-t3ven/features/demo.md`) drives the real app on the
fake T3, whose `demo` scenario is invented. The clip starts 1 s before the card arrives:

| s | Glasses | Caption |
|---|---|---|
| 0.0 | Now: `All clear`, `1 agent working` | |
| 1.0 | The card: `1/1 done just now`, `+ web: add dark mode to settings`, the reply's first lines | |
| 2.7 | The menu: `Send "commit and open a PR"` above `Open`, the cursor on `Open` | tap |
| 3.3 | The cursor on `Send "commit and open a PR"` | swipe |
| 3.9 | `Sent`, then Now with `Started` and `1 agent working` | tap |

Every gap is the app's own. The menu needs a tap before the swipe, and the first tap waits 1.7 s
for T3's suggestion, which comes 1.5 s after a run ends.

## The optics

`scripts/lib/demo.ts` holds the numbers, each with its source, and `place()` turns them into px.

| Number | Value | Source |
|---|---|---|
| Display field of view | 27.5 deg diagonal over the 640x350 panel | Even's G2 spec, via [VR & AR Wiki](https://vrarwiki.com/wiki/Even_Realities_G2) and [a G2 developer review](https://nervegna.substack.com/p/living-with-and-building-for-the) |
| Canvas apps draw on | 576x288 of the panel | the same review; `AGENTS.md` |
| Camera field of view | 82 deg diagonal | the clip's metadata names a Pixel 8 Pro; [GSMArena's review](https://www.gsmarena.com/google_pixel_8_pro-review-2629p5.php) |
| Where the canvas sits | its centre 7 deg above the camera's axis | a guess: reviewers put it "in the upper part of your vision" |
| Lens transmission | 98% | Even's spec (VR & AR Wiki): so the scene is not dimmed anywhere |

With both as pinhole projections the canvas covers 21.7 x 10.9 deg, 373x187 px on a 1008x1344
view: 0.65 camera px per display px. Stabilisation may crop the phone's view, which would make
the canvas a little larger than drawn. The canvas is head-locked: it holds still while the view
drifts.

The light: the simulator's own frames give each pixel's level. A display pixel is a square
emitter, so the canvas is shrunk by area averaging, given a slight glow (a Gaussian of 3 px at
half strength), coloured the simulator's pure green and added to the scene. A lit pixel is 1.6
times the scene's white before it clips: a 1200-nit panel against a room at night. Against white
curtains the green washes out, as it does through the real lens. No box sits behind it.
