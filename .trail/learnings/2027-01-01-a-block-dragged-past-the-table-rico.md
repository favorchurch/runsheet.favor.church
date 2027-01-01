---
title: "A block dragged past the table's edge stopped following in Safari's engine, because its scrollbars take the point from the cell behind"
author: Rico
date: 2027-01-01
branch: office/380cc7bc/X1
cost: { minutes: 72, tokens: 779374 }
id: l-8f412885
scope: repo
status: active
src: agent
touches:
  - src/v3/bulk/block/s671Screens.tsx
  - tests/table-select-671/pictures.pw.ts
  - src/v3/bulk/block/__tests__/blockDrag.test.tsx
  - src/v3/bulk/block/useBlockDrag.ts
  - tests/table-select-671/helpers.ts
  - tests/table-select-671/select.pw.ts
  - src/v3/bulk/block/s671BlockIndex.tsx
  - ".scratch/x1-d605/mutations.json"
  - tests/table-select-671/zz-probe.pw.ts
  - src/v3/bulk/BulkGrid.tsx
---

## Decided
A drag that holds a block past the edge of the table tries the edge first and, when no cell is there, a point just inside the scrollbar strip. This keeps the exact edge wherever nothing covers it.

## Tried and ruled out
Taking the WebKit failure for a headless artifact: a headed WebKit run and a run with video recording both showed the same stuck block. The base table has the same hit-testing gap without the block feature.
Checking only that the table scrolled and that many cells were marked: that passed while the block never followed. Assert that the block reaches the last column.

## Watch out
Headless WebKit paints late: after a scroll it can miss cells until something paints, and a tall page can screenshot as blank frames. Lay picture sheets out in Chromium.
Keys sent by a test within 50ms of selecting a cell are followed by the grid scrolling back to that cell.

In the code: src/v3/bulk/block/useBlockDrag.ts (under, SCROLLBAR), src/v3/bulk/block/__tests__/blockDrag.test.tsx, tests/table-select-671/select.pw.ts (drag held at an edge), tests/table-select-671/pictures.pw.ts (sheet).
