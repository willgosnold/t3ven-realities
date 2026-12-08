# Wake phrase measurement, 2026-12-08

Run: `nice bun scripts/wake-measure.ts --t3 --compare /tmp/address-exact.ts`, where the compared router is `src/voice/address.ts` before the one-letter rule (as of 7db5559, exact spellings only). Piper does not say a line the same way twice, so a rerun synthesizes new audio and its numbers move; the compare rows run both routers on the same decodes. The operator rows are counts: the forms put in front of their decodes are the synthetic voices' forms in the first table.

## How the ear writes the phrases (Piper voices, alone)

| Voice | Said | Parakeet final, session hints | Routed | Moonshine partial | Routed |
|---|---|---|---|---|---|
| lessac | Hey T-3PO | Hey T3P Yo. | yes | A T-3PO | yes |
| lessac | T-3PO | T-3PO | yes | T-3PO | yes |
| kristin | Hey T-3PO | A T3PAO | yes | Het3po. | no |
| kristin | T-3PO | T three P O | yes | T-3PO | yes |
| norman | Hey T-3PO | Hey T-3PO | yes | Hey T-3PO | yes |
| norman | T-3PO | T three p o | yes |  | no |
| alan | Hey T-3PO | Haiti 3PO | no |  | no |
| alan | T-3PO | T-3PO | yes | T-3PO | yes |
| cori | Hey T-3PO | Hey to three p o | yes | Hey to three, p. o. | yes |
| cori | T-3PO | T3 Pf O | yes | T three, P. O. | yes |

## T3 Code's speech, the phrase then "What is the agent doing right now?"

| Voice | Said | T3's final | Routed to T-3PO |
|---|---|---|---|
| lessac | Hey T-3PO | Hey T-3PO What is the agent doing right now | yes |
| lessac | T-3PO | T-3PO. What is the agent doing right now? | yes |
| kristin | Hey T-3PO | Hey T3POO, what is the agent doing right now | no |
| kristin | T-3PO | T-3PO What is the agent doing right now | yes |
| norman | Hey T-3PO | Hey, T-3PO, what is the agent doing right now | yes |
| norman | T-3PO | T three P O What is the agent doing right now | yes |
| alan | Hey T-3PO | Hey T-3PO What is the agent doing right now | yes |
| alan | T-3PO | T-3PO What is the agent doing right now | yes |
| cori | Hey T-3PO | Hey to 33, P, O What is the agent doing right now | no |
| cori | T-3PO | T3, PO What is the agent doing right now | yes |

## The router

| Set | Addressed, caught | Words after the name kept | Unaddressed, taken as addressed |
|---|---|---|---|
| Names corpus, 5 Piper voices | 97 of 100 (97.0%) | 88 of 97 | 0 of 200 |
| Operator's recordings, text only, 9 written forms each | 320 of 360 (88.9%) | 320 of 320 | 0 of 40 |
| Names corpus, --compare router on the same decodes | 83 of 100 | | 0 of 200 |
| Operator's recordings, --compare router | 160 of 360 | | 0 of 40 |

Written forms the operator's clips were given: "Hey T3P Yo", "T-3PO", "A T3PAO", "T three P O", "Hey T-3PO", "T three p o", "Haiti 3PO", "Hey to three p o", "T3 Pf O"

Names-corpus fronts the router missed: "Haiti 3PO. Also add", "Hei T-3PO Open the", "Hei T-3PO also add"

## Thread addressing (lab, not shipped)

| Set | Named a thread: right, wrong, missed | Unaddressed, taken for a thread |
|---|---|---|
| Names corpus | 31, 0, 19 of 50 | 0 of 200 |
| Operator's recordings | - | 0 of 40 |

How the front of each addressed names-corpus clip came out (first four words):
  4x Hey T-3PO. Rebase feat/ear2
  4x T-3PO. Send this to
  3x T-3PO. Tell Jarvis to
  3x T-3PO. Run bun test
  3x T-3PO. Try Haiku for
  3x Hey T-3PO. Tell T-3PO
  3x Hey T-3PO. Check the
  2x T-3PO. Open your client.ts
  2x T-3PO Raise MAX_HINTS to
  2x Hey T-3PO. Grab for
  2x T-3PO. Add a case
  2x Hey T-3PO. Also add
  2x T-3PO. Update my.files so
  2x T-3PO. Silero hears the
  2x Hey T-3PO. Open the
  2x Hey T-3PO. Run the
  2x Hey T-3PO. Ship it
  2x Hey T three P
  2x Hey T-3PO tell the
  2x Hey T-3PO Run the
  2x Hey T-3PO The Transcriber
  1x Hey T3PEO! Tell T3PEO
  1x Hey T-3PO! Open the
  1x Hey T-3PO! Tell the
  1x Hey T-3PO! Run the
  1x T-3PO? Stop, that's the
  1x Hey T-3PO! Check the
  1x Hey T-3PO! The Transcriber
  1x Hey T-3PO! Ship it
  1x T-3PO. Razemax hints to
  1x Hey T-3PO, tell the
  1x T-3PO Edecase T hints.test.ts
  1x T-3PO. Stop. That's the
  1x Hey T-3PO. The Transcriber
  1x T-3PO Silero hears the
  1x T-3PO open your client.ts
  1x Hey T-3PO Open the
  1x T-3PO tell Jarvis to
  1x T-3PO run bond test
  1x Hey T-3PO grep for
  1x T-3PO add a case
  1x Hey T-3PO also add
  1x T-3PO stop, that's the
  1x Hey T-3PO Check the
  1x T-3PO update my dotfiles
  1x T-3PO Try Haiku for
  1x T three P O
  1x T-3PO. Open earClient.ts and
  1x T-3PO. Raise MAX_HINTS to
  1x Hey T-3PO Grep for
  1x Haiti 3PO. Also add
  1x T-3PO. Sop, at the
  1x T-3PO. Upvate my dot
  1x HT3PO. The Transcriber interface
  1x Hey T-3PO Tell T3
  1x T3, PFO. Open earClient.ts
  1x T3, PFO Raise MAX_HINTS
  1x Hei T-3PO Open the
  1x T3, PFO. Send this
  1x Hey ti three, p
  1x T3, PFO. Tell Jarvis
  1x T3. PF O. Run
  1x Hey to three, p
  1x T3, Pf O add
  1x Hei T-3PO also add
  1x T3, Pf O. Stop
  1x T3 PFO update my
  1x T3. PFO Try Haiku
  1x Hey T-3PO she pit
  1x T3, Pf O. Silero
