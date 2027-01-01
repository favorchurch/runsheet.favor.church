---
title: A retry of a create goes on when a stopped call still holds the lock
author: Rico
date: 2026-12-31
branch: fix/restore-and-create-once-1231
cost: { minutes: 35, tokens: 123536 }
id: l-43b48473
scope: repo
status: active
src: agent
touches:
  - src/server-actions/internal/writeLock.ts
  - src/server-actions/v3/plan/activities.test.ts
  - src/server-actions/v3/plan/applyOfflineBatch.test.ts
  - src/server-actions/v3/plan/operations.ts
---

## Decided
The lock on one request's create only puts two sends in order. A retry waits up to 5 seconds, then goes on without the lock and finishes the half-made activity it finds.

## Tried and ruled out
- Answering "failed" when the lock stays busy. A call that stopped halfway can keep the lock for up to a minute, so every retry in that time failed and the activity stayed half made.

## Watch out
- The first review approved the version with this fault. The full test run found it.
- In tests, a call stopped halfway keeps its lock for the following tests in the same file too, so one cause shows up as many failures and long timeouts.
- After changing a lock helper, run the tests of everything that uses it again. A passing count from before that change proves nothing.

In the code: oneAtATime and MAKE_WAIT_MS in src/server-actions/v3/plan/operations.ts, withWriteLock in src/server-actions/internal/writeLock.ts, mockLock in activities.test.ts and applyOfflineBatch.test.ts, PR 682.
