---
title: Runsheet Office runs Rico authorizes end to end use end state merge with a hand-run prod deploy
author: Rico
date: 2026-12-20
branch: docs/learnings-leftovers-1220
cost: { minutes: 50, tokens: 173942 }
id: l-a2a8f2fd
scope: repo
status: active
src: agent
touches:
  - src/components/runsheet/RunsheetTableEditor.tsx
  - src/lib/v3/plan/classicSaveLocks.ts
  - src/server-actions/rockSaveRunsheetItemsFromTable.test.ts
  - src/server-actions/rockSaveRunsheetItemsFromTable.ts
  - src/server-actions/v3/plan/operations.ts
  - src/lib/v3/roster/rosterModel.test.ts
  - src/lib/v3/roster/rosterModel.ts
  - src/v3/live-edit/__tests__/liveWorkspace.test.tsx
  - src/v3/roster/AssignmentSheets.tsx
  - src/v3/roster/__tests__/RosterScreen.test.tsx
---

## Decided
When Rico authorizes merge end to end for a Runsheet Office run, start it with end state merge: Office posts "REVIEW: APPROVED head <sha>" and merges pinned to that head. The orchestrator still does the prod deploy by hand with the Vercel CLI under the deploy lock, because Office finds no deploy command for this repo. Used for #286 Global (run cf38e6a4).
For visual review against a Gold Stamped prototype, give each UI task one composite reference built from the stamped renders it owns, and have executors capture fixture ids G286-<render id> at each render's exact viewport.
On Services > Global, a Global event with no runsheet yet shows a row that is itself the create control for editors. The whole row is one button that opens the New Global runsheet sheet. A muted outline plus icon sits vertically centred at its right edge, at every width including phones. There is no visible "Create runsheet" label. Viewers get a plain, non-interactive row with no icon. Rico decided this on 2026-12-20 after the Gold Stamped design (revision 8d023a11f6a1) was approved, so it supersedes that design's R4/A3 row button.
A Global runsheet belongs to one Rock schedule id and one Manila date. Finding the runsheet by its title is allowed only as a fallback, and the match counts only when stored data proves the same schedule id and date. When two Global events would get the same title (same name, date and start time), creating the second is refused instead of returning the first event's runsheet. Rico chose to fix this before landing (2026-12-20). He did not waive it, although two Global schedules with the same name and time are unlikely for the pilot.

## Tried and ruled out
magick montage for the composite: it read "-background gray85" as an input file and produced a broken canvas. Resizing each render to x900, then +append per row and -append the rows, followed by +repage, worked.
- The stamped design: a primary 44px "Create runsheet" button inside the row, under the text below 600px and at the right edge from 600px. Rico rejected it.
- A button beside the row card, outside its border. Not chosen.
- A button directly under the row card. Not chosen.
- No create control on the rows, leaving only the header "New service" sheet. Not chosen.
- Waiving the finding and landing with a follow-up issue. Rico chose to fix it now.
- Matching by title alone. The title leaves out the schedule id, so two schedules with the same name and time shared one runsheet.

## Watch out
Before running office amend --drop-accept, check the exact stored text. A drop given the full criterion with escaped quotes matched nothing. A prefix such as "Unit tests for time helpers" matched.

In the code:
- office start ... --end-state merge --base origin/main --gear L --blast-radius production
- composites: .scratch/cf38e6a4/ref-services-global.png, ref-workspace-global.png
- fixture registry the G286 ids join: src/v3/fixtures/registry.ts
- The stamped renders still show the old button. Visual comparison against them should ignore that row button and compare everything else.
- Give the row button an accessible name that names the event, for example "Create runsheet for <event>", because there is no visible label.

In the code: src/v3/services/ (Global list row), src/v3/fixtures/registry.ts (G286-* fixtures), Office run cf38e6a4, requirements r3.
- A partly filled runsheet carries a fill marker while its template items are copied in. The list and direct links treat a marked runsheet as not created yet. A marker older than 5 minutes is cleaned up on the next create.
- Office's visual review captured identical screenshots for different fixture states, so it never returned a verdict. Check the screens by hand.

In the code: src/server-actions/v3/global/createGlobalRunsheet.ts (findGlobalChannelByTitle, fill token kept in ForeignId), src/server-actions/v3/global/listGlobalEvents.ts, tests/unit/global/globalServerActions.test.ts.
