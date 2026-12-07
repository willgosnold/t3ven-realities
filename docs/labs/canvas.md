# Canvas lab: own every pixel?

**Verdict: PARTIAL.** Ship one small image region, a 288x32 strip above a stock list. Do not ship full-canvas screens or bitmap reading. Each image tile costs hundreds of milliseconds on the glasses, and the cost grows with detail. Text is all detail.

## What works (simulator 0.9.5, SDK 0.0.16)

- Four 288x144 image containers tile the 576x288 screen. A full-screen text container with `content: " "` and `isEventCapture: 1` sits behind them (lowest `zOrderIndex`) and takes taps. Image containers cannot capture events.
- `updateImageRawData` accepts PNG bytes as `number[]`. Raw Gray8 (one byte per pixel, 41,472 bytes per tile) also renders in the simulator. Only PNG is proven on glasses ([g2-engine](https://github.com/Jadoking/g2-engine)).
- The scene draws into one framebuffer of levels 0..15. Each tile is cropped and compared with what the glasses show, and only changed tiles are sent. The fleet keeps static parts (glyph, title) in the left tiles and moving parts (sparkline, age) in the right tiles, so a tick sends 2 of 4 tiles. The hybrid page sends 1 strip tile per tick and the left strip once.
- A stock list under an image strip keeps scrolling and selecting while the strip updates.
- A text container on `rebuildPageContainer` holds 999 bytes, not 1,000. The simulator logs a validation error and the bridge promise never settles, which hangs any caller that awaits it.
- Screens: `docs/shots/canvas/`. 01 fleet, 02 stock text, 03 canvas small text, 04 canvas large text, 05 hybrid, 06 and 07 bench on glasses and phone.

## Density (counted from the screenshots, same reply)

| Surface | Rows | Columns | Characters of the reply on screen |
|---|---|---|---|
| Stock text container | 10 | about 65 (proportional) | 380 |
| Canvas large (5x8 font at 2x, about stock cap height by eye) | 15 | 47 | 510 |
| Canvas small (5x8 font at 1x, 7 px caps) | 31 | 95 | 1,547 (the whole reply) |
| Stock list | 7 rows at a 40 px pitch | | |
| Canvas fleet | 12 rows: glyph, title, 26-bar sparkline, age | | |

## Cost

| Number | Value | How |
|---|---|---|
| Simulator round trip per tile | median 3 ms, range 2 to 7 ms, n=42 | `performance.now()` around `updateImageRawData`, bench and fleet. The limiter is local IPC: the simulator applies neither Bluetooth nor the 100 ms pacing. It says nothing about the glasses. |
| Simulator 4-tile frame | median 38 ms, last 10 frames | Includes about 6 ms of PNG encoding per tile. |
| PNG per tile | fleet 1.5 to 2.0 KB, small text 2.4 to 5.1 KB, strip 0.5 KB | Console log `bytes=`. |
| LZ4 of 4-bit pixels per tile | fleet 1.9 to 3.8 KB, small text 2.6 to 6.8 KB, strip 0.3 to 0.5 KB | `lz4Size(pack4(tile))`. It matched the `lz4js` reference within 4 bytes on 21 compressible test tiles. On noise, `lz4js` stores raw bytes, as the model assumes. |
| Hardware, flat tile | 149 to 203 ms | Measured by g2-engine on G2 glasses, 2026-10-09, median of 6. |
| Hardware, 288x144 noise tile | 3,264 ms | Same run. That works out to about 7 KB/s of incompressible 4-bit pixels. |
| Hardware, `textContainerUpgrade` | 59 ms | Same run. |

**Estimate, not measured.** The model is 150 ms plus 0.15 ms per LZ4 byte. It reproduces g2-engine's noise tiles within 13% (1,705 ms against 1,677 ms at 144x144, and 539 ms against 478 ms at 72x72) and underestimates flat 288x144 tiles by up to 40 ms. Nobody has measured mid-detail content such as text, so treat these as plus or minus 50%:

| Update | Tiles sent | Estimated time on glasses |
|---|---|---|
| Fleet, first paint | 4 | 2.4 s |
| Fleet, tick (sparklines and ages) | 2 | 1.0 s |
| Reading page, small font | 4 | 3.4 s |
| Reading page, large font | 4 | 2.9 s |
| Hybrid strip, tick | 1 (288x32) | 0.2 s |

The official "around 800 ms" per full-screen refresh is four flat tiles at about 200 ms each, the best case. After the fixed cost, bitmap text costs about 1.8 ms per character in the small font and 4.5 ms in the large font. A stock text update moves about 450 characters in 59 ms.

## What the simulator cannot tell us

Bluetooth time, how the panel renders 16 levels (g2-engine could tell about 10 apart in simulator shots), whether a 7 px font survives the waveguide, how visible the tile-by-tile tearing is during a 3 s paint, battery cost, and whether Gray8 works on glasses.


## Hardware test (10 seconds)

1. Run `bun run dev` on a machine on the phone's network.
2. Run `bunx evenhub qr --ip <LAN IP> -p 5173 --path "/labs/canvas.html?mode=bench"` and scan the code with the Even app.
3. Wait 10 seconds. The glasses and the phone show `TILE` (median ms per dense-text tile), `FRAME` (four tiles), `TEXT` (a text update) and `EST` (the model's prediction).
4. Tap through the modes. The phone table shows the median per mode. **send gray8** tests the raw format.

Reopen full-canvas screens only if the measured `TILE` for dense text stays under about 300 ms.
