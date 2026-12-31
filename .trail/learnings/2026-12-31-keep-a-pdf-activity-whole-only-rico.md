---
title: "Keep a PDF activity whole only when it surely fits, or the export never finishes"
author: Rico
date: 2026-12-31
cost: { minutes: 200, tokens: 1165455 }
id: l-923beea0
scope: repo
status: active
src: agent
touches:
  - jest.config.ts
  - src/v3/workspace/__fixtures__/sharedHistory.tsx
  - src/v3/workspace/__tests__/sharedHistory.helper.test.tsx
  - tests/setupAfterEnv.ts
  - AGENTS.md
  - package.json
  - src/server-actions/v3/roster/leader/read/leaderReadActions.ts
  - src/server-actions/v3/roster/leader/read/picker.test.ts
  - src/server-actions/v3/roster/leader/read/picker.ts
  - src/server-actions/v3/roster/leader/scope/leaderScope.ts
---

## Decided
An activity in the exported PDF is kept whole only when it surely fits under the page's repeated header. Its lines are counted on the high side, and a tall header lowers the limit. A longer one breaks, and its start, duration and title print again on the next page.
Tests with a screen wait up to 10 seconds for a change, and one test may take 120 seconds. The limits are real time, and on a busy Mac a different file failed on each of three full runs of the same unchanged code.

## Tried and ruled out
- Counting lines with an average letter width. Wide capitals were counted too low and the export never finished.
- Blaming the repeated title cells and cutting long rows into parts by hand. The hang stayed, so the repeated cells were not the cause.
- Running the full suite again until it is clean: three runs gave three different failures and cost queue turns.
- Taking every now-and-then failure for a slow machine. The New service sheet test failed at low load because the app really lost a pick made the instant the list appeared.

## Watch out
A block that may not break, is taller than the room under the repeated header and shorter than the bare page is moved to the next page for ever. The test then hangs instead of failing: run it with a time limit. Section headings have the same risk and must count their title as well as their notes.

In the code: mostLines and wholeRowLines in src/lib/runsheetExport/pdfDocument.tsx, tests in pdfRows522.test.ts, PR 683. The library's page split is splitNodes in @react-pdf/layout.
Before blaming load, run the failing file alone and time it. Server code run inside a simulated browser has no crypto.randomUUID, so a new lock there can fail quietly as "Rock could not be reached"; take it from node:crypto. One failure in the kept-draft test of the Table is still not explained.

In the code: tests/setupAfterEnv.ts, testTimeout in jest.config.ts (PR 681), src/server-actions/v3/services/createLease.ts (PR 682), src/v3/services/NewServiceSheet.tsx (PR 685).
