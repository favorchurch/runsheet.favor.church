---
title: "Screen tests that open a table cell must let the last test's history step land before the next"
author: Rico
date: 2026-12-31
branch: office/93f4d29a/T1
cost: { minutes: 38, tokens: 573782 }
id: l-f8208c29
scope: repo
status: active
src: agent
touches:
  - src/v3/bulk/__tests__/placeWordBar.test.ts
  - src/v3/bulk/__tests__/wordBar.test.tsx
  - src/v3/bulk/words/WordBar.tsx
  - src/v3/bulk/words/placeWordBar.ts
  - src/v3/bulk/words/useWordTools.tsx
  - src/v3/editor/BulkFormatBar.tsx
  - tests/table-words-671/words.pw.ts
  - src/v3/bulk/words/s671WordsScreens.tsx
  - tests/table-words-671/playwright.config.ts
  - src/v3/bulk/BulkGrid.tsx
---

## Decided
A screen test that opens a table cell has to unmount at the end of each test and wait a moment before the next one starts. Do it in afterEach: cleanup(), then wait about 50ms.

## Tried and ruled out
Looking for the fault in the component under test. The first test passed and later ones failed with the cell closed again: an open cell holds a browser history entry, unmounting goes back, and the popstate lands inside the next test and closes its cell.

## Watch out
The failure reads as the screen misbehaving, not as test order. It shows only from the second test of a file.

In the code: useCellHistory in the Bulk edit grid; see the afterEach in src/v3/bulk/__tests__/wordBar.test.tsx.
