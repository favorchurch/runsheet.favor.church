---
title: "A restore, add or duplicate sent again finishes the activity the first call made"
author: Rico
date: 2026-12-23
branch: office/cf43ce6e/T1
cost: { minutes: 22, tokens: 18151 }
id: l-a51e509b
scope: repo
status: active
replaces: l-51d558ae
src: agent
touches:
  - src/server-actions/v3/plan/operations.ts
  - src/server-actions/v3/plan/applyOfflineBatch.ts
---

## Decided
Restore with a request key, offline add and offline duplicate share one path. The new activity carries a "still being filled" form of the key from creation, and the plain form once every field is saved. A retry that finds the first form fills only the empty values, so another person's save is kept. The live add and duplicate buttons carry no key and keep the single bulk save.

A failed field save takes out only a row that same call created: an earlier call's row may hold what others typed. A duplicate retry whose source is gone leaves the unfinished copy and answers "not found", which the client treats as final.

## Tried and ruled out
Writing the key only after the fields made a second activity when the key was refused. Writing the finished key at creation let a retry answer with a half-filled activity. A new table or column for request keys was not needed.

## Watch out
- An incomplete activity remains if Rock refuses a field and the removal, or the server stops, and nobody retries.
- Two calls that both reach Rock before either creates the row make two copies.
- A duplicate retry reads the source as it is now, so later source edits land in the copy's empty fields.
- A complete copy whose finished mark failed, with its source then deleted, is reported as incomplete.
- A value cleared on the unfinished activity is filled in again.
- "Fill only what is empty" relies on item attributes having no default value in Rock. None of the runsheet ones had one on 2026-12-23.

In the code: src/server-actions/v3/plan/operations.ts (createOnce, createPendingRow, finishPendingRow, removeUnfinishedRow; markers are the item ForeignKey, v3pend: then v3op:).
