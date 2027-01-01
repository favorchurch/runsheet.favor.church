---
title: "Formatting many table cells at once needs an editor without the trailing paragraph, or lists are misread"
author: Rico
date: 2026-12-31
branch: office/380cc7bc/T2
cost: { minutes: 36, tokens: 571330 }
id: l-377428fd
scope: repo
status: active
src: agent
touches:
  - src/v3/bulk/BulkGrid.tsx
  - src/v3/bulk/block/BlockMenu.tsx
  - src/v3/bulk/block/__tests__/actions.test.tsx
  - src/v3/bulk/block/formatCells.ts
  - tests/table-select-671/select.pw.ts
  - src/v3/bulk/block/BlockNote.tsx
  - src/v3/bulk/block/__tests__/grid.test.tsx
  - src/v3/bulk/block/actions.ts
  - src/v3/bulk/block/block.css
  - src/v3/bulk/block/s671BlockIndex.tsx
---

## Decided
- The block's format tools (issue 671) run each text cell through one headless TipTap editor, not one mounted editor per cell. A stand-in object answers the shared format bar, so the bar itself is unchanged.
- That editor has StarterKit's trailing node off, and drops a stored trailing empty paragraph on load.
- Many cells are one draft op (`cells`) written in one pass. Writing them one `set` at a time copies the changed-cell map each time, which grows with the square of the cells.

## Tried and ruled out
- The shared cell schema as it is: with the trailing paragraph selected too, a cell that is all list does not read as a list, so the toggle cannot turn it off and rebuilds it with an empty bullet. The single-cell menu still does this.

## Watch out
- In the browser a text cell first shows its words plain and draws the rich text after. A spec that reads a cell's HTML to compare it later must first wait for a list item to show.
- After Undo the Save bar keeps an empty message element. Assert that it has no text, not that it is gone.
- The Save bar also has a status role, so a test finds the block's note by its own data attribute.

In the code: src/v3/bulk/block/formatCells.ts, src/v3/draft/model.ts (setValues), tests/table-select-671/select.pw.ts (drawn).
