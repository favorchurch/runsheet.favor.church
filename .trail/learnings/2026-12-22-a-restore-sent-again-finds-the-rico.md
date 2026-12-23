---
title: A restore sent again finishes the activity the first call made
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
Undo of a delete sends the same request key again when it cannot tell how the first try ended. The recreated activity carries a "still being filled" form of that key from the moment it is created, and the plain form once every field is saved. A retry that finds the first form fills only the values still empty, so a value someone else saved meanwhile is kept, and then answers with that same activity.

A field save that fails on a row the same call just created takes that row out, whether Rock refused it or never answered: the save reports only success or failure. The retry then makes a fresh whole activity. An unconfirmed finished mark, or a row left by an earlier call, never leads to taking it out.

## Tried and ruled out
When the finished form could not be written and the row could not be read back either, the answer is "not confirmed": the row is left alone, and the same key finds it. Answering saved there dropped the key for a row that might be gone. A Rock error on a restore also makes the client wait before sending the key again, as no answer does, because the request may have reached Rock.

Never taking a row out after a failed field save was ruled out, because every real refusal would leave a half-filled activity on a live runsheet. Writing the restore fields directly, to tell a refusal from no answer, was not needed for the no-second-copy promise.

Writing the key only after the fields was ruled out: a complete activity whose key was refused looked like no activity at all, and the retry made a second copy. Writing the finished key in the create call was ruled out too, because a retry would then answer with a half-filled activity. Taking the incomplete row out when a retry fails was ruled out, because by then others may have typed into it. A new table or column for request keys was not needed.

## Watch out
What can still remain:
- An incomplete activity, when Rock refuses a field and also refuses to take the row out, or the server stops, or the answer to the create was lost, and nobody sends the restore again.
- Two copies, when two calls both reach Rock before either has created the row. The client waits about 10 s and sends one at a time.
- A field save or a removal that Rock answers late, after the call has given up. If Rock carries out a removal only after a retry has already finished that row, the activity goes again, and the plan shows it gone at the next refresh.
- After Rock answers a restore with an error, the workspace does not guess whether an activity it shows later is the one that call made. If someone deletes that activity by hand, brings it back with Undo and then undoes the first delete too, there are two rows.
- No "Restored activity" entry in the change log, when Rock stored the finished mark, its answer was lost and the row could not be read back.
- A value someone cleared on the unfinished activity is filled in again by the retry.
- A first call still running can remove the row in the instant between reading it as unfinished and the retry marking it done. Rock has no conditional delete.
- If someone deletes an unfinished activity by hand, brings it back with Undo and then undoes the first delete too, there are two rows.

In the code: src/server-actions/v3/plan/operations.ts (restoreOnce, createPendingRow, finishRestoredRow; markers are the item ForeignKey, v3pend: then v3op:), src/server-actions/v3/plan/activities.test.ts ("sent again with the same request key"). The shared fake Rock does not store ForeignKey from a create, so that test file wraps its post.
