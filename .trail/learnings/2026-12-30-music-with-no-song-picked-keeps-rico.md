---
title: "Music with no song picked keeps its mark through Undo and Duplicate, carried beside the plan's song value"
author: Rico
date: 2026-12-30
branch: fix/small-bugs-1230
cost: { minutes: 1, tokens: 6280 }
id: l-e46c8214
scope: repo
status: active
src: agent
---

## Decided
- An activity marked as music with no song picked keeps that mark when it is deleted and brought back, and when it is duplicated. The plan sent to the page still shows "no song", and carries the mark beside it for people who may edit only, never in the export.
- In the code: Rock stores "0" in SONGITEMID. `PlanActivity.unpickedMusic` carries it, `ActivitySnapshot.songItemId` and `DraftNewRow.songItemId` use 0 for it, and a new row of the draft holds "0" (`UNPICKED_SONG`).

## Tried and ruled out
- Putting "0" in the plan's own `fields`: every compare, conflict check and Undo reads that value, and "0" does not equal an empty song there, so untouched rows would read as changed.

## Watch out
- The mark has to reach the page: Duplicate, and Undo of a removal saved from the Table, build the new row there from the plan, not on the server.
- saveField takes "0" for a stored row only with `restoring: true`.
