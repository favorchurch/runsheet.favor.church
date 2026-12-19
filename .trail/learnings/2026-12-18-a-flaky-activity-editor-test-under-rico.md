---
title: "A flaky activity editor test under load is retried, not waived, when Office integration fails on it"
author: Rico
date: 2026-12-18
branch: fix/remove-runsheet-bottom-tab-1217
cost: { minutes: 3, tokens: 9953 }
id: l-908bcae9
scope: repo
status: active
src: agent
touches:
  - ".office/plans/6e5464a3/PLAN.md"
  - src/lib/scheduleOccurrences.ts
  - src/lib/scheduleOccurrences.test.ts
  - src/v3/editor/__tests__/ActivityEditor.test.tsx
---

## Decided
When an Office integration check fails on a test the change doesn't touch, rerun that test file alone on the exact integrated tree. If it passes there, retry integration unchanged with office resume. Do not waive the check or edit the test.

## Tried and ruled out
Waiving the integration check: a waiver needs landing authority and hides a real failure if one shows up later.

## Watch out
The activity editor test "removes a person and adds one from the Rock search" can time out under host load. Its suite took 114 s in a full integration run, and the findByRole wait for "Ana Lopez" expired. Alone on the same tree it passed 3 out of 3 times.

In the code: src/v3/editor/__tests__/ActivityEditor.test.tsx:312. Rerun with pnpm exec jest src/v3/editor/__tests__/ActivityEditor.test.tsx in a scratch worktree of office/<run>/integration (symlink node_modules), never in the task worktree.
