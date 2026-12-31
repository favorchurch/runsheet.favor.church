---
title: A virtual Jest mock of a file that exists is skipped when an earlier test file has loaded it
author: Rico
date: 2026-12-31
branch: office/380cc7bc/T3
cost: { minutes: 7, tokens: 121432 }
id: l-0124ad2b
scope: repo
status: active
src: agent
touches:
  - ".scratch/671-flake/alpha-sequencer.cjs"
  - src/v3/bulk/paste/__tests__/grid.test.tsx
  - src/v3/bulk/block/__tests__/grid.test.tsx
---

## Decided
A Jest mock of a module file that exists must not be registered as virtual. The one suite that has to load on a tree without the file makes it virtual only when the file is missing, and resets a mock that hands out one-off return values before each test.

## Tried and ruled out
Reading two failures that came and went (a refused key, then a clipboard read that should not happen) as timing under load, or as a one-off value leaking from the test before. Load and repeats of the file alone never fail it. Both failures come from test-file order: the screen under test was calling the real function, not the mock.

Why: Jest keeps resolved module ids for all files a worker runs. A virtual mock is keyed by the path without extension, so when an earlier file has already resolved the same import to the real file, the mock is passed over. A new test file runs first (no timing history) and passes, then fails once its duration is known and it runs later.

## Watch out
jest.restoreAllMocks in Jest 29.7 restores spies only. Unused mockReturnValueOnce values stay queued for the next test.

In the code: src/v3/bulk/paste/__tests__/grid.test.tsx. Reproduce with --runInBand and a test sequencer that sorts by path, running src/v3/bulk/block/__tests__/grid.test.tsx first.
