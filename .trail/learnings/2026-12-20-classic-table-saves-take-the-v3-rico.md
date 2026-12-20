---
title: "Classic table saves take the V3 per-cell lock, and both editors keep writing"
author: Rico
date: 2026-12-20
branch: feat/classic-save-cell-locks-253
cost: { minutes: 12, tokens: 40491 }
id: l-4ee5d59e
scope: repo
status: active
src: agent
touches:
  - src/components/runsheet/RunsheetTableEditor.tsx
  - src/lib/v3/plan/classicSaveLocks.ts
  - src/server-actions/rockSaveRunsheetItemsFromTable.test.ts
  - src/server-actions/rockSaveRunsheetItemsFromTable.ts
  - src/server-actions/v3/plan/operations.ts
  - ".scratch/leftovers-1220/pr253.md"
---

## Decided
Classic table saves take the same per-cell lock V3 field saves use. Both editors keep writing. Rico chose this on 2026-12-20 for #253.

## Tried and ruled out
Retiring classic-editor writes on V3 services: a product call Rico did not take. Locking inside the shared bulk save: its other callers (V3 copy, create, restore) would take locks they do not need.

## Watch out
In the code: only the classic editor goes through rockSaveRunsheetItemsFromTable. Cell names come from classicSaveLockCells and must stay equal to canonicalFieldKey names that V3 locks on, or the two editors stop excluding each other. Order and start-time changes are not locked in V3 either.
