---
title: "Bulk edit is accepted against the stamped design scene by scene, with Baseline read for footprint only"
author: Rico
date: 2026-12-20
branch: office/3b9a425b/T7
id: l-7c4e19a2
scope: repo
status: active
src: agent
touches:
  - scripts/v3-visual/r7.ts
  - scripts/v3-visual/r7Footprint.ts
  - scripts/v3-visual/r7Tolerances.ts
  - scripts/v3-visual/r7Report.ts
  - tests/bulk-r7/playwright.config.ts
  - tests/bulk-r7/checks.spec.ts
  - tests/bulk-r7/scenes.spec.ts
  - jest.config.ts
---

## Decided
The Bulk edit build (issue 351) is accepted against the Gold Stamped R7 design, not by eye. 30 designed scenes are compared with the design's own captures at 390x844, 820x1180 and 1440x900, from the local fixture routes /dev/v3/R7-<scene>. The 31st scene, Baseline, is today's Bulk edit and is read for footprint only (DESIGN W1): column rules equal, row heights equal except a row with a song line (up to 23px taller, 41px where the song wraps at tablet width as the design does), header 44px against the baseline's 47px. It is never a pixel target.

A tolerance is a record of a known difference, not an approval. A scene is held to 0.1% (anti-aliasing) unless r7Tolerances.ts lists it, and a listed scene carries the causes with their source files. The report lists every difference the shared causes do not account for as an open item. Each is fixed or goes back to Rico for a new stamp. Nobody widens a tolerance to make a run green.

The 102 browser checks of the design (R7/tools/checks.mjs) are a Playwright spec, tests/bulk-r7/checks.spec.ts. labels.ts holds their labels and each section asserts it recorded exactly those, so a check cannot be dropped or renamed unnoticed. The spec starts its own dev server (V3_FIXTURE_GALLERY=1) and is not in CI. jest ignores tests/bulk-r7 twice: in testPathIgnorePatterns and with a negated testMatch, because `pnpm test:unit` passes its own --testPathIgnorePatterns on the command line and that replaces the config's list.

## Tried and ruled out
- Comparing Baseline pixel by pixel. The design's baseline has a format strip above the table and a "View only" note in the People header, which the build removed on purpose.
- Reading every row's height against the design. The footer band (issue 360) is taller than the one the design was drawn on, so the last row is cut off at 900px and up. Rows are read above the footer's top, in both images.
- Treating a song row as exactly 23px taller. The row is as tall as its tallest cell, so a taller People cell takes part of it: the allowance is 0 to 23px.
- Passing the Text colour press in the cell menu twice to get the swatches up. Playwright's click scrolls the menu's tool strip into view in the same frame as the press, and that scroll event closes the swatches as they open. Scroll the button into view first and let it settle, as a person does.

## Watch out
- Ratios are re-measured, not nudged, when the build changes: T6's song space, phone reveal and list margin fixes dropped them (tablet Selected cell 5.5% to about 1%). A change that moves a ratio up needs a named cause in R7_CAUSES: main's issue 362 shows a dash for an empty People cell where the design says "None", which is such a cause once this stack is on main.
- The tablet Slow Songs row was 79px against the design's 96px (the design wraps the song, the build did not): defect 201388. T6 A18 (letter-spacing: normal on the song button, Tailwind preflight had passed tbody's tightened tracking to buttons) fixed it, the cause is gone from R7_CAUSES, and the tablet ratios dropped from about 5% to under 1%. The footprint check lets a tablet song row be 41px taller (R7_SONG_WRAP_PX).
- Port 8000 may already be taken by another run's dev server. The config does not kill it: set R7_PORT to run on another port (and R7_REUSE_SERVER=1 to use a server you started). Only stop servers you started.
- A scene that edits a cell is captured by a stable screenshot, which can land inside the one-second "Saving" state. r7.ts waits for the header to say Saved (and for Live in the live-service scene) before it captures.
- A scroll sent right after a tap on a phone is undone: the table brings the tapped cell into view a few frames later. Wait 300ms before scrolling in a check.
- The tool strip that scrolls on a phone is .v3-wsbar-tools itself. The Attach link button is its sibling of .tc-bar-scroll, not inside it.
- The default fixture needs a People search service, or the People picker has no Add person. r7Screens.tsx gives every scene one.

In the code:
- scripts/v3-visual/r7.ts: captureR7Target, compareR7Capture, maskFor (the footer band), runR7Scene.
- scripts/v3-visual/r7Tolerances.ts: R7_RATIOS, R7_CAUSES, R7_KNOWN_ROW_DELTAS.
- scripts/v3-visual/r7Report.ts: report.md and the Office artifacts (ts-node, see its header for the command).
- tests/bulk-r7/: playwright.config.ts (R7_PORT, R7_REUSE_SERVER), checks.spec.ts, scenes.spec.ts, labels.ts, support.ts.
