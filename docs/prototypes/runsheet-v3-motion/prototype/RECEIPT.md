# Runsheet V3 motion and gestures: design receipt

Status: **AWAITING GOLD STAMP**

| Item | Value |
|---|---|
| Artifact | `.scratch/runsheet-v3-motion-design/prototype/` in the runsheet.favor.church working copy. Also committed on the branch `design/runsheet-v3-motion` under `docs/prototypes/runsheet-v3-motion/`, pushed to origin on Rico's instruction (2026-12-14). No PR, no merge. The 2026-12-15 revision was committed and pushed the same way on the deputy's relayed go-ahead while Rico was away |
| Revision (content hash) | `sha256:2913f60d0a0d3e4a4b2ab664861a064c1a643588c6c6aa4119e4cf75667a06ab` = SHA-256 of `MANIFEST.sha256`, which lists the SHA-256 of all 275 files (every file except this receipt) |
| Verify | `cd prototype && shasum -a 256 -c MANIFEST.sha256 && shasum -a 256 MANIFEST.sha256` |
| Base | Gold Stamped revision 6, `sha256:52ab04b0f2ecd0d80e2df26f63589aa7aba2430075f7c5569619aec2ff47053f`, verified before copying, not edited |
| Produced | 2026-12-14, by Claude Fable 5.2 as designated designer (Rico picked the model for this pane) |
| Original intent | `~/.claude/skills/rico-mode/state/briefs/runsheet-motion-gold-stamp.md`, SHA-256 `150e9df02636c75ae40e6a18ae978f14e81fbdf04eb2033b44468da0e95af3c5`, read unchanged |
| Scope asking for the stamp | SPEC.md section 14 and the files in CHANGES-vs-rev6.md |
| Open it | `cd prototype && python3 -m http.server 4177 --bind 127.0.0.1`, then `http://127.0.0.1:4177/index.html`. A server is left running on that port from this session. Rico reviews it at `https://osmanthus.taileb0cbd.ts.net:4177/index.html` |
| Supersedes | `sha256:889d1ab8c3de93f67b5460953e8851890f90f45e16f7910794f7fb3dc43cf06a` (commit 86f9476), reviewed by Rico on 2026-12-14 and sent back with changes. Never stamped. Then `sha256:6fdf5e42f4837b77468ddacaee1e59f9d75db01398c952a4a36a0a6ff8ebdf7a` (commit 90f2a65), reviewed by Rico on 2026-12-15 and sent back with changes. Never stamped |

## Human decisions recorded so far (not the Gold Stamp)

- 2026-12-14, Rico, relayed by rico-mode as the answer to ask b54c74: "Q1-A. Base the motion prototype on Gold Stamped rev 6, not rev 5. Gestures (swipe, drag-to-reorder) only where editing is allowed. No gestures in the read-first live state. Bulk edit stays as rev 6 has it. Continue to AWAITING GOLD STAMP." The question was raised because the brief names revision 5 while revision 6 was stamped on 2026-12-13 and taken into the build.
- 2026-12-14, Rico, relayed by rico-mode: push `design/runsheet-v3-motion` to origin, push only, no PR or merge.
- 2026-12-14 23:29, Rico's review of revision 889d1ab8, verbatim: "Animations have some flickering. Background colors changing shouldn't be distracting or shouldn't change at all when transitioning states. I want top bar and bottom bar esp on mobile to be more static and only the active pane indicators animating for them." This is a change request, not a stamp. The response is SPEC 14.20.
- 2026-12-15, Rico's review of revision 6fdf5e42, typed in the design pane, verbatim: "Top bar in home/roster/services should be sticky on top. Then services should not have empty space by the bottom of its top bar." and then "\"Editing is off during service\" I need you to hide this when scrolled (not sticky on top),and add an edit button also within the runsheet dotted menu before Share". Change requests, not a stamp. The response is SPEC 14.21.

## Gold Stamp

Not given. Only Rico can give it, for this exact hash. A change to the artifact changes the hash and needs a new stamp for the affected scope.

| Approver | Evidence | Date | Revision |
|---|---|---|---|
| | | | |

## What was inspected

- 219 scripted renders on the final code: the 84 revision 5 screens, the 76 revision 6 screens and 59 new motion states (MG), at 320, 390, 768, 844 by 390, and 1440 wide. Each was checked by script for JavaScript errors (0), sideways overflow (0) and touch targets under 44 px (0, with one exception noted below). Results: `../render-results.txt`.
- 56 motion journeys driven with real pointer input (press, move, release), all pass (45 from the first revision, M46 to M52 for the first review, M53 to M56 for the second): `../journey.mjs`, `../journey-results.txt`. They cover every required demonstration 3 to 20, permissions, offline, failure, reduced motion and desktop.
- The 21 revision 6 journeys were run again on this code, all pass.
- Looked at by eye, about 60 images over five passes: MG-01, 02, 03, 05, 06, 08 to 12, 15, 17, 20 to 28, 31, 32, 34 to 40, 46, 48, T1 to T4, D1 to D3, plus slow-motion frames of the editor, tab, open service, back, sheet, sign-in entry and hint. Fixes made from these: decline error layout, hover tint on a lifted row, editor hidden under the tab bar, old page covering the new one in tab changes, hint row choice, accept panel overflow, Undo button size, a failed save not marking its row, lifted row running off the screen edges.
- Review changes: 29 transitions captured frame by frame at 390 x 844 in 4x slow motion (14 frames each), and 6 each at 768 x 1024 and 1440 x 900. In every one the script sampled the bars on every animation frame: position, height, colour and opacity never changed and no animation ran inside them other than the current-item mark. All 29 phone sheets were looked at by eye, three rounds, with fixes between rounds (list in SPEC 14.20). Sheets: `checks/frames/` on the branch.
- Second review (2026-12-15): all 219 renders, both journey sets and the frame captures were run again on the final code. Looked at by eye: Home, Roster and Services scrolled at 390, 768, 1024, 1440 and 1920 wide, the Runsheet tab at the top, scrolled, offline, with conflicts, at 320 and with the menu open, and editing on and off. One fault found and fixed this way: at 900 and up the first version of the fixed title block covered the top of the rail.
- Contrast computed for every new colour pair, lowest 5.1 to 1 (journey M45).

## Not verified

- Feel at full speed. The designer cannot watch motion. Timing was judged from spring maths, scripted state and stills taken during 4x slow motion. Rico's own hands on a phone are the real test, and the reason the stamp is his.
- Real devices, Safari and Firefox, real touch input, frame rate on older phones. One Chromium browser with simulated pointers was used.
- Screen readers were not listened to. Roles, names, inert states and announcements are set.
- Vibration patterns (not testable in this browser, not available to web pages on iPhone).
- No independent design review was run. The checks above are evidence, not a verdict.
- MG-36 is a still taken mid-transition. The View button is measured at 82 by 26 px there because it is part-way through its entry scale. At rest it is 137 by 44.
- How a browser's own edge-swipe back gesture interacts with a row swipe that starts at the screen edge.
- Whether the flicker Rico saw is fully gone on his phone. The causes found in frames are fixed and listed in SPEC 14.20, but his report did not name screens, and frames from a desktop Chromium are not his device.

## For Rico at the stamp

1. U4: the intent says the decline reason is mandatory. The stamped rule is "only when that Rock team asks for one". This design keeps the stamped rule. Say if every decline must carry a reason.
2. R1 to R9 in SPEC 14.17 are the designer's choices. The ones most worth a look in the hand: R1 (a full left swipe opens the decline confirmation), R2 (each move saves at once, with Undo), R3 (drop on the header to cancel).
3. Q-S in SPEC 14.17: sheets and the phone editor still cover or dim the bars, as in revision 6. Say if the bars must stay clear even then.
5. T1 to T6 in SPEC 14.21 are how the 2026-12-15 requests were read. Three choices to check: the Services second line says "8 services you can open" (T3); at 900 and up the reading row stays in the header, because it takes no extra height there (T4); on a phone the header grows from one row to two in one step when editing turns on (T6).
4. R10 to R12 in SPEC 14.17: offline strip moved under the page bar on phones, the orange tint on someone else's change removed, the flying editor title removed.
