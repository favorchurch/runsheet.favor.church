---
title: A virtual Jest mock of a file that exists is skipped when an earlier test file has loaded it
author: Rico
date: 2026-12-31
branch: office/380cc7bc/T3
cost: { minutes: 34, tokens: 249186 }
id: l-0124ad2b
scope: repo
status: active
src: agent
touches:
  - ".scratch/671-flake/alpha-sequencer.cjs"
  - src/v3/bulk/paste/__tests__/grid.test.tsx
  - src/v3/bulk/block/__tests__/grid.test.tsx
  - src/v3/bulk/BulkGrid.tsx
  - tests/bulk-r7/checks.spec.ts
  - src/v3/bulk/block/__tests__/actions.test.tsx
  - src/v3/bulk/block/__tests__/read.test.ts
  - src/v3/bulk/block/read.ts
  - src/v3/bulk/paste/__tests__/source.test.ts
  - src/v3/bulk/paste/source.ts
---

## Decided
A Jest mock of a module file that exists must not be registered as virtual. The one suite that has to load on a tree without the file makes it virtual only when the file is missing, and resets a mock that hands out one-off return values before each test.
The phone-width Undo scene of the Bulk edit design suite that times out now and then is an old flake, not a regression: left alone.

## Tried and ruled out
Reading two failures that came and went (a refused key, then a clipboard read that should not happen) as timing under load, or as a one-off value leaking from the test before. Load and repeats of the file alone never fail it. Both failures come from test-file order: the screen under test was calling the real function, not the mock.

Why: Jest keeps resolved module ids for all files a worker runs. A virtual mock is keyed by the path without extension, so when an earlier file has already resolved the same import to the real file, the mock is passed over. A new test file runs first (no timing history) and passes, then fails once its duration is known and it runs later.
Judging it from a few runs. One timeout in 20 opens against none in 10 on the base looked like a regression. At 60 opens each, same machine, in alternating blocks of 20, the base showed it too: 5 of 60 on the branch and 2 of 60 on the base, with the same error (the Undo button never becomes enabled). The errors come in clumps, so count in alternating blocks and not one side after the other.

## Watch out
jest.restoreAllMocks in Jest 29.7 restores spies only. Unused mockReturnValueOnce values stay queued for the next test.

In the code: src/v3/bulk/paste/__tests__/grid.test.tsx. Reproduce with --runInBand and a test sequencer that sorts by path, running src/v3/bulk/block/__tests__/grid.test.tsx first.
The same suite has six tests that fail on the base (three checks and the three scene sizes). Compare by name against the base before reading a failure as yours. Its text() helper reads innerText, so it returns nothing for a cell that holds an input: an assertion that such a cell did not change passes whatever happens. Duration has durationText().

In the code: tests/bulk-r7 (scenes.spec.ts scene table-undo-redo at mobile; support.ts text, durationText).
