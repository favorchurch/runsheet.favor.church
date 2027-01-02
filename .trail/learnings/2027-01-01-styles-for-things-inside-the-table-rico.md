---
title: "Styles for things inside the Table come with the grid, or they are missing offline"
author: Rico
date: 2027-01-01
branch: office/93f4d29a/X1
cost: { minutes: 11, tokens: 221200 }
id: l-021d7cba
scope: repo
status: active
src: agent
touches:
  - src/v3/bulk/__tests__/wordsAndBlock.test.tsx
  - package.json
  - src/v3/bulk/fixtures/index.tsx
  - src/v3/bulk/__tests__/wordStyles.test.ts
  - src/v3/bulk/words/styles.ts
  - src/v3/bulk/words/WordBar.tsx
  - src/v3/bulk/block/styles.ts
  - src/v3/offline/__tests__/shell.test.ts
  - src/v3/bulk/BulkGrid.tsx
---

## Decided
A stylesheet that belongs to something inside the Table must come with the grid's own code, not be fetched when the thing first shows. The offline app keeps only the stylesheets its own page names, and the offline Table is editable, so a sheet fetched on demand is simply not there offline and the tools show unstyled.

## Tried and ruled out
Fetching the sheet when the small formatting bar mounts: the fetch fails offline and the failure is swallowed, so nothing reports it. The test that guards the offline page only looks at the sheets the editor and the offline workspace load, so it does not catch a new on-demand sheet.

## Watch out
Loading with the grid can put the sheet BEFORE the other bulk sheets, which load later. Where two rules have equal weight, check they say the same thing or make the intended one heavier.

In the code: src/v3/bulk/words/styles.ts and src/v3/bulk/block/styles.ts (try/require), imported by WordBar.tsx and BulkGrid.tsx; src/v3/offline/__tests__/shell.test.ts; src/v3/bulk/__tests__/wordStyles.test.ts.
