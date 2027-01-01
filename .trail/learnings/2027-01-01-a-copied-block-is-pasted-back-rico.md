---
title: "A copied block is pasted back from its top-left, whichever corner it was selected from"
author: Rico
date: 2027-01-01
branch: office/380cc7bc/X1
cost: { minutes: 50, tokens: 313995 }
id: l-f19d3668
scope: repo
status: active
src: agent
touches:
  - src/v3/bulk/BulkGrid.tsx
  - src/v3/bulk/paste/__tests__/grid.test.tsx
  - src/v3/bulk/block/__tests__/format.test.ts
  - src/v3/bulk/block/__tests__/read.test.ts
  - src/v3/bulk/block/format.ts
  - src/v3/bulk/block/read.ts
  - src/v3/bulk/block/s671Screens.tsx
  - src/v3/bulk/paste/__tests__/plan.test.ts
  - src/v3/bulk/paste/plan.ts
  - ".scratch/X1/measure.cjs"
---

## Decided
A paste on a block starts at its top-left cell, whichever corner the block was made from, as the stamped design's prototype does. The clipboard block carries no orientation. Typing, Enter and Tab still act on the cell the block started from.
A fixture scene that presses the grid waits for what is on the page, not for time: the table, the open day tab, the fonts, and the grid's own delayed scroll of a newly selected cell.

## Tried and ruled out
Recording the selected column in the clipboard block and choosing key placement by it: more rules, and a repeated paste could switch from by-key to by-position and write the wrong column.
Waiting only for the first cell: the day tabs arrive later, so a tab press did nothing, and they move the table, which undid the scroll. Scrolling right after the block was drawn: the grid then scrolled the selected cell back into view.

## Watch out
The start and the selected cell differ on a backwards block. "Has the person moved on" compares the selected cell, not the paste start, and both are read when the paste is asked for, because a waiting paste key can outlive the block.
In the code: askPaste and applyPaste in src/v3/bulk/BulkGrid.tsx.
The delayed scroll is a timer in the grid with no mark on the page. The scene sees it by wrapping scrollIntoView on the cell it presses.
In the code: useScene in src/v3/bulk/block/s671Screens.tsx, CARET_SETTLE_MS in src/v3/bulk/BulkGrid.tsx.
