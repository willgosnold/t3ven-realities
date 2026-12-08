# Archify's diagnosis, checked against the code {#diagnosis-review}

One finding was a real tangle: `src/t3po/hud.ts`, a parser kept for the retired `HUD:` block, was imported by `src/t3` and `src/digest`, so `src/t3` and `src/t3po` depended on each other. It is fixed since: the parser moved to `src/t3/old-hud.ts`, beside its readers, and a test keeps `src/t3` from importing `src/t3po`. The other findings are true facts about a kernel-shaped app. They are not problems. This review reads the analysis at commit 8c2b820; `diagnosis.html` is rebuilt from the current tree.

- The error-level cycle rests on one import of one legacy helper.[](source:thread-decode)
- The hub and concentration warnings describe the pure kernel, which the design puts at the centre.[](source:architecture)
- Two of the five complexity warnings deserve a look: the phone page's mount function and the lexicon's world reader.

@answer scope="Archify 3.3.5 Code Analysis, TypeScript adapter, 192 files at commit 8c2b820, tests excluded, run on bob on 2026-12-08"
@meta locale=en repo_url=https://github.com/willgosnold/t3ven-realities.git repo_revision=8c2b82019747fe42ca20304e10d815ed38f7c873
@source thread-decode title="src/t3 imports the T-3PO suffix stripper" path=src/t3/thread-decode.ts lines=14:14
@source digest-imports title="src/digest imports hud text helpers and the HUD block parser" path=src/digest/digest.ts lines=4:6
@source hud-phone title="src/hud imports a type from src/phone" path=src/hud/state.ts lines=17:17
@source phone-hud title="src/phone imports the check's verdict from src/hud" path=src/phone/hardware.ts lines=6:6
@source architecture title="docs/ARCHITECTURE.md: the HUD is one pure loop" path=docs/ARCHITECTURE.md lines=1:20
@source phone-page title="mountPhonePage" path=src/phone/page.ts lines=453:468
@source lexicon-world title="liveWorld" path=scripts/lexicon.ts lines=120:130

## What Archify reported {#reported}

Archify gave 61 findings: 1 error, 14 warnings and 46 notes. These are the error and the warnings, worded as Archify gave them.

| Finding | Archify's words |
| --- | --- |
| Cycle, error | `src/t3` and `src/t3po` depend on each other at package level |
| Cycle, warning | `src/digest`, `src/hud`, `src/phone` and `src/surface` form one dependency component |
| Hub | `src/hud`: 10 modules depend on it and it depends on 6 |
| Concentration | `src/t3` and `src/t3po` reach 75% of modules, `src/voice` 65%, `src/hud`, `src/digest`, `src/phone` and `src/surface` 55% |
| Complexity | `mountPhonePage` 47, `liveWorld` 66, the fake T3's command handler 32, `check.update` 25, `padStep` 25 |

## Which findings hold up {#verdicts}

| Finding | Verdict |
| --- | --- |
| `src/t3` and `src/t3po` cycle | The cycle comes from one import. `thread-decode.ts` calls `withoutHudSuffix` from `src/t3po/hud.ts`. `src/digest/digest.ts` calls `extractHud` from the same file. The parser reads old messages and belongs to neither module. {good:Agree} |
| `src/digest`, `src/hud`, `src/phone`, `src/surface` component | `src/hud` reading `src/surface/profile.ts` is by design: device numbers live there. The `src/hud` and `src/phone` pair is real. `src/hud/state.ts` takes the `Unpaired` type from `src/phone`, and `src/phone/hardware.ts` takes the check's `verdict` from `src/hud`. {caution:Partly} |
| `src/hud` is a hub | The pure kernel is meant to sit in the middle. Every surface and driver depends on it. {bad:Disagree} |
| Concentration | `src/t3` is the only code that talks to T3, so most modules reach it. `src/t3po` scores the same 75% only because of the cycle. {bad:Disagree} |
| `mountPhonePage` 47 | One function of 204 lines wires every card of the phone page. {good:Agree} |
| `liveWorld` 66 | It reads T3, git, `gh`, host and unit names and the ear's corrections in one 95-line function. It is a nightly script, so the risk is low. {good:Agree} |
| Fake T3, `check.update`, `padStep` | A test fake, a step switch and a gesture recogniser. The branches are the domain. {caution:Fine} |

@callout level=note title="Where the full workbench is"
Archify's own report is `diagnosis.html` in the same folder. It holds all 61 findings, the module atlas and the source excerpts. The coverage counts 192 TypeScript files. The three Python files and the Kotlin app were not analysed.
