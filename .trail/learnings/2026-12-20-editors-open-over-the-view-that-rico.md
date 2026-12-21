---
title: "Editors open over the view that opened them, so Close never switches view"
author: Rico
date: 2026-12-20
branch: fix/compare-editor-overlay-342
id: l-c3c578bf
scope: repo
status: active
src: agent
touches:
  - src/v3/workspace/ServiceWorkspace.tsx
  - src/v3/workspace/workspace.css
---

## Decided
An editor or panel belongs to the view that opened it (Rico, issue 342, 2026-12-20). Tapping a time in this service's own Compare column opens that activity's editor over Compare for anyone who can edit, and Close returns to the same table, scroll and focus. Compare turning on or off closes an open editor, so it never reappears in a different view. View-only people still leave Compare at the tapped activity, because there is no editor to overlay. The compare table itself stays read only.
For times in another service's column, Rico chose F2: open that service's page, with Back and a "Back to compare" returning to the same compare scroll. He did not want editing in place there.

## Tried and ruled out
Clearing Compare and then opening the editor over the Timeline (the R5 behaviour): Close then landed on the Timeline, which Rico reported as a bug.

## Watch out
Don't reset the editor on mount when Compare is off. A ?activity= deep link opens with an editor, so the reset must fire only when Compare changes, not on the first render.
At 1180px and up the normal editor is a sticky side column in the timeline grid. Compare has no such grid, so the editor opened from Compare needs its own fixed-drawer rule.

In the code:
- src/v3/workspace/ServiceWorkspace.tsx openService (compare branch), wasComparing effect, editorOpener ref
- src/v3/workspace/workspace.css .v3-ws-cmp-ed (1180 and up)
- Navigation audit and the F2-F5 plan: issue 342
