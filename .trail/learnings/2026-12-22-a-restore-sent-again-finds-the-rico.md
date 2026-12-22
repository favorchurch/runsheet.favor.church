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
A second copy is still possible if the server stops between creating the activity and marking it, if the marker write is refused (it is only logged), or if the create succeeds and a later part of the same write fails. A half-written activity has no marker, so a retry cannot find it. Closing this needs the key written in the create call itself.

In the code: src/server-actions/v3/plan/operations.ts (insertRow writes ForeignKey after the create; replayedRow reads it; runRestoreActivity), src/server-actions/v3/plan/activities.ts restoreActivity requestKey.
