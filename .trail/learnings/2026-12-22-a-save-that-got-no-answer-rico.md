---
title: "A save that got no answer may have landed, so reverting it has to send again"
author: Rico
date: 2026-12-22
branch: office/694c3ae4/T1
cost: { minutes: 1, tokens: 1246 }
id: l-4b0d08d5
scope: repo
status: active
src: agent
touches:
  - src/v3/sync/fieldCells.ts
  - src/v3/sync/fieldSync.ts
---

## Decided
When a save that takes a change back gets no answer, the old value is put on screen and also sent again, against the value that was tried, because no answer does not say whether Rock wrote it. Rock then ends with what the screen shows whether or not the first request landed.

## Tried and ruled out
Simply setting the field back to what it was fails because the save engine sees the value equal to the last confirmed one and marks it saved and sends nothing, while Rock may already hold the undone value.

## Watch out
The same care applies to anything that reverts a field after a failure: a refusal is certain, silence is not. A failure can also belong to an earlier save that was still in flight, not to the value now on screen.

In the code: watchStep in src/v3/sync/fieldCells.ts, resend in src/v3/sync/fieldSync.ts.
