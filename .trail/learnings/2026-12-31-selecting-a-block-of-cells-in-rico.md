---
title: "Selecting a block of cells in the Runsheet table: what a browser does that the tests do not show"
author: Rico
date: 2026-12-31
branch: office/380cc7bc/T1
cost: { minutes: 1, tokens: 2469 }
id: l-472a9190
scope: repo
status: active
src: agent
touches:
  - tests/table-select-671/select.pw.ts
---

## Decided
- The Table's block of cells (issue 671) is held by activity id and column key, starting at the selected cell, and is drawn per cell with ::before and no z-index, so cells pass under the pinned Activity column.
- The block's stylesheet is pulled in with a require inside try/catch, not a dynamic import: the offline shell only caches what a page's HTML names, and Jest cannot parse a stylesheet.
- A test that Office runs against reverted source may import only modules the base already has, so the block's screen tests read the clipboard and the DOM, never the block's own modules.

## Tried and ruled out
- Letting a right press or Ctrl+click inside a block focus the pressed cell: focus moves the selected cell, which ends the block before its menu opens. Jest does not show it (firing contextmenu focuses nothing), so assert the mousedown is default-prevented.
- Leaving Delete and Backspace alone for view-only people because nothing should happen: WebKit goes back a page on a Backspace nothing takes, so the app is left.

## Watch out
- A count of whole activities taken from design pictures can differ from the real table because wording on a row changed after the pictures and wraps. Compare against the grid without your change before treating it as your defect.
- With one cell, the plain-text clipboard form is the cell's own text, unquoted. An Activity cell with a song is then two lines, and a paste into an Activity cell must take the name from the Runsheet table form, or the song is joined to the name.

In the code: src/v3/bulk/block/ (model.ts, styles.ts, read.ts copiedTitle), BulkGrid.tsx onCellMouseDown and onGridKey, tests/table-select-671/select.pw.ts ROOMS.
