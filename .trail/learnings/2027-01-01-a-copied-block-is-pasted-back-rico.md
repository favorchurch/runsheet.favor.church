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
  - src/v3/bulk/BulkGrid.tsx
  - src/v3/bulk/paste/__tests__/grid.test.tsx
---

## Decided
A paste on a block starts at its top-left cell, whichever corner the block was made from, as the stamped design's prototype does. The clipboard block carries no orientation. Typing, Enter and Tab still act on the cell the block started from.
## Tried and ruled out
Recording the selected column in the clipboard block and choosing key placement by it: more rules, and a repeated paste could switch from by-key to by-position and write the wrong column.
## Watch out
The start and the selected cell differ on a backwards block. "Has the person moved on" compares the selected cell, not the paste start, and both are read when the paste is asked for, because a waiting paste key can outlive the block.
In the code: askPaste and applyPaste in src/v3/bulk/BulkGrid.tsx.
