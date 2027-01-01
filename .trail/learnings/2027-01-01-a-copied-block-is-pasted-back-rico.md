---
title: "A copied block is pasted back from its top-left, whichever corner it was selected from"
author: Rico
date: 2027-01-01
branch: office/380cc7bc/X1
cost: { minutes: 4, tokens: 118449 }
id: l-f19d3668
scope: repo
status: active
src: agent
touches:
  - src/v3/bulk/block/format.ts
  - src/v3/bulk/block/read.ts
  - src/v3/bulk/paste/plan.ts
  - src/v3/bulk/BulkGrid.tsx
  - src/v3/bulk/paste/__tests__/grid.test.tsx
  - src/v3/bulk/paste/__tests__/plan.test.ts
  - src/v3/bulk/block/__tests__/read.test.ts
  - src/v3/bulk/block/__tests__/format.test.ts
---

## Decided
Pasting several cells onto a standing block starts at its top-left cell, not at the cell it was selected from. The clipboard block also records which of its columns it was selected from, so pasting on that single cell after the block has ended still lands column by column.
## Tried and ruled out
Only recording the selected column: rows selected bottom-up would still paste one block height lower while the block stands. Shifting the start row by the recorded anchor: wrong for a paste on any other cell, which starts at the selected cell.
## Watch out
A paste that repeats a by-name paste must ignore the block start, because it uses the column the first paste was made from.
In the code: ClipBlock.anchor, planPaste onBlock, applyPaste in src/v3/bulk/BulkGrid.tsx.
