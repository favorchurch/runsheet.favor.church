---
title: A restore sent again finds the first copy only if that activity got its marker
author: Rico
date: 2026-12-22
branch: office/694c3ae4/T1
cost: { minutes: 1, tokens: 9311 }
id: l-51d558ae
scope: repo
status: active
src: agent
touches:
  - src/server-actions/v3/plan/operations.ts
  - src/server-actions/v3/plan/activities.ts
---

## Decided
Undo of a delete sends the same request key again when a restore got no answer, and Rock answers with the activity the first call made. The key is stored on the new activity only after it is created, so this protects the common case (the answer was lost) and not every case.

## Tried and ruled out
A new table or column for request keys was not added: the existing free-text marker that offline replay already uses is enough for a lost answer. Dropping the step after a call with no answer was ruled out, because the activity would then be impossible to bring back.

## Watch out
An incomplete row can stay on the runsheet beside the whole activity until someone removes it. This happens when Rock refuses a field of the recreated activity and then also refuses to remove that row, and when the server stops right after creating the row. The retry still answers with a whole activity, never the incomplete one, because the incomplete row never got the key. That holds only while the key is written after the fields: writing it first would hand the retry the incomplete row.

A second whole copy is also possible if the first call saved everything but the key (the server stopped, or Rock refused the key write, which is only logged) and its answer was lost. Closing this needs the key written in the create call itself, together with a way to tell a finished row from a half-written one.

In the code: src/server-actions/v3/plan/operations.ts (insertRow writes ForeignKey after the fields; replayedRow reads it; bulkWrite removes a row left by a failed save), src/server-actions/v3/plan/activities.ts restoreActivity requestKey, src/server-actions/v3/plan/activities.test.ts (the three half-finished restore cases).
