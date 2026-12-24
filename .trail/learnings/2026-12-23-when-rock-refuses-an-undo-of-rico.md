---
title: "When Rock refuses an undo of a row move, older steps wait for the reload"
author: Rico
date: 2026-12-23
branch: office/cf43ce6e/T2
cost: { minutes: 29, tokens: 52402 }
id: l-93db44d6
scope: repo
status: active
src: agent
touches:
  - package.json
  - src/server-actions/v3/plan/activities.test.ts
  - src/server-actions/v3/plan/activities.ts
  - src/server-actions/v3/plan/operations.ts
  - src/server-actions/v3/plan/schemas.ts
  - src/v3/bulk/__tests__/rowCommands.test.ts
  - src/v3/bulk/rows/rowCommands.ts
  - src/v3/workspace/ServiceWorkspace.tsx
  - src/v3/workspace/__tests__/sharedHistory.moves.test.tsx
  - src/v3/workspace/fixtures/data.ts
---

## Decided
Undo and redo of a row move check every place still to be passed, on screen and then against Rock, before each write. When Rock answers that its order changed, the steps behind that one wait until the plan reloads.
Why: a reload is not immediate, so the rows on screen are still the old ones. The history tries the next older step straight away, and would drop a step that is still valid, or write one.

In the code: rowCommands.ts (moveStep), BulkRowOperations.outdated in the workspace types, outdatedRows in ServiceWorkspace.tsx.

## Tried and ruled out
Letting the walk carry on after the refusal, as it does for a step that no longer matches the screen. Both moves of one activity were lost on a single press.

## Watch out
Each place is still its own Rock write. A refusal partway leaves the row between places, and the next press continues from there.
Full Jest runs of these folders time out at 30 s per test on a heavily loaded machine. Rerun the failing files alone with a longer test timeout before reading them as failures.
