---
title: "Run jest with the .scratch worktrees excluded, or it hangs and fails on duplicate React"
author: Rico
date: 2026-12-20
branch: fix/leftovers-roster-a11y-tests-1220
cost: { minutes: 21, tokens: 116552 }
id: l-ef2295b3
scope: repo
status: active
src: agent
touches:
  - src/lib/v3/roster/rosterModel.test.ts
  - src/lib/v3/roster/rosterModel.ts
  - src/v3/live-edit/__tests__/liveWorkspace.test.tsx
  - src/v3/roster/AssignmentSheets.tsx
  - src/v3/roster/__tests__/RosterScreen.test.tsx
  - src/v3/roster/__tests__/declineReasons.test.tsx
  - ".scratch/leftovers-1220/pr.md"
---

## Decided
Local jest runs ignore the agent worktrees under .scratch/, which hold full copies of the repo.

## Tried and ruled out
Plain jest --runInBand with path filters: it picked up .scratch/*/wt copies, failed with 'Cannot read properties of null (reading useSyncExternalStore)' from two Reacts, and looked hung for minutes.

## Watch out
In the code: add --testPathIgnorePatterns '/.scratch/' --testPathIgnorePatterns '/node_modules/' --modulePathIgnorePatterns '/.scratch/' and pass the path filter after --. Changing the decline fieldset from group to radiogroup also breaks tests that query getByRole('group') (declineReasons.test.tsx, RosterScreen.test.tsx).
